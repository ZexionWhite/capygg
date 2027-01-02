import { container } from '@sapphire/framework';
import { or } from '@prisma/orm-postgres/orm-client';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Guild, GuildMember, Role } from 'discord.js';
import type { Models } from '../../prisma/contract.js';
import { createLogger } from '../logger.js';
import { riotClient } from '../riot/client.js';
import type { RiotRequestPriority } from '../riot/request-queue.js';
import { ELO_TIERS, QUEUES, REGIONS } from '../constants.js';
import { isRegion, normalizeEloTier } from '../types/index.js';
import { observePlayer } from '../notifications/service.js';
import { formerRoleKey } from '../roles.js';
import { recordRankHistory, type RankObservation } from '../seasons/history.js';
import { syncSeason } from '../seasons/finalize.js';
import { getCurrentSeason } from '../seasons/state.js';
import { UNRANKED } from '../seasons/labels.js';
import { logEloSync, logRoleChange, logCronTick, logError } from '../logging/index.js';
import { aggregateChampions, detectOtp, SR_QUEUE_IDS } from '../profile/stats.js';

const logger = createLogger('player-automation');
type RiotAccount = Scalars<Models.public_RiotAccount>;

const SR_QUEUES = SR_QUEUE_IDS;
const ARAM_QUEUES = [450, 720, 2400];

const LANE_KEYS = ['TOP', 'JUNGLE', 'MID', 'ADC', 'SUPPORT'] as const;
// Mismas claves que ELO_TIERS (Title Case) y que /setup / roleDefinitions. Incluye Unranked: la verificación
// también asigna ese rol, así que acá hay que poder quitarlo cuando la persona empieza a rankear.
const ELO_TIER_KEYS = Object.keys(ELO_TIERS) as Array<keyof typeof ELO_TIERS>;

type LaneKey = (typeof LANE_KEYS)[number];

export interface AutomationOptions {
	/** Si se indica, solo se actualiza ese servidor (por ejemplo cuando alguien ya vinculado entra a uno nuevo). */
	guildId?: string;
	priority?: RiotRequestPriority;
}

export interface AutomationResult {
	/** Cambios de rol de elo, región, OTP, posición y distinción que se hicieron. */
	elo: number;
	region: number;
	otp: number;
	lane: number;
	distinctions: number;
	/** `true` si no se pudo consultar el rango a Riot (los roles de elo quedaron como estaban). */
	eloFailed: boolean;
}

type EloLookup =
	| {
			ok: true;
			tier: string;
			riotTier: string;
			division: string | null;
			lp: number | undefined;
			wins: number;
			losses: number;
			rankHistory: Array<{ queue: string; observed: RankObservation | null }>;
	  }
	| { ok: false; error: unknown };

/** Rango de Solo/Duo de una cuenta, ya normalizado a la key de ELO_TIERS. Una sola consulta por cuenta, sin importar cuántos servidores haya. */
async function lookupSoloTier(account: RiotAccount, priority: RiotRequestPriority): Promise<EloLookup> {
	try {
		if (!isRegion(account.region)) throw new Error(`Región inválida "${account.region}".`);
		const entries = await riotClient.getLeagueEntriesByPuuid(account.puuid, account.region, priority);
		const solo = entries.find((entry) => entry.queueType === QUEUES.SOLO);
		const rankHistory = [QUEUES.SOLO, QUEUES.FLEX].map((queue) => {
			const entry = entries.find((candidate) => candidate.queueType === queue);
			return {
				queue,
				observed: entry
					? {
							tier: entry.tier,
							division: entry.rank,
							lp: entry.leaguePoints,
							wins: entry.wins,
							losses: entry.losses
						}
					: null
			};
		});
		// normalizeEloTier devuelve la key de ELO_TIERS (Title Case), que es la misma que guarda GuildRole.
		const tier = solo ? (normalizeEloTier(solo.tier) ?? 'Unranked') : 'Unranked';
		return {
			ok: true,
			tier,
			riotTier: solo?.tier ?? 'none',
			division: solo?.rank ?? null,
			lp: solo?.leaguePoints,
			wins: solo?.wins ?? 0,
			losses: solo?.losses ?? 0,
			rankHistory
		};
	} catch (error) {
		return { ok: false, error };
	}
}

async function saveRankSnapshots(
	puuid: string,
	account: RiotAccount,
	snapshots: Array<{ queue: string; observed: RankObservation | null }>
): Promise<void> {
	await Promise.all(
		snapshots.map(({ queue, observed }) =>
			recordRankHistory(puuid, observed, queue).catch((error: unknown) =>
				logger.warn(`No pude guardar el historial ${queue} de ${account.gameName}#${account.tagLine}.`, error)
			)
		)
	);
}

/**
 * Re-evaluates elo, region, lane, OTP and profile distinctions
 * after new match/mastery data is persisted.
 */
export async function refreshPlayerAutomation(puuid: string, options: AutomationOptions = {}): Promise<AutomationResult> {
	const result: AutomationResult = { elo: 0, region: 0, otp: 0, lane: 0, distinctions: 0, eloFailed: false };
	const priority = options.priority ?? 'background';

	const account = await container.prisma.orm.public.RiotAccount.first({ puuid });

	if (!account) return result;

	let eloLookup: Promise<EloLookup> | null = null;
	const getElo = (): Promise<EloLookup> => (eloLookup ??= lookupSoloTier(account, priority));
	const requestedElo = (): Promise<EloLookup> | null => eloLookup;

	const guildRecords = await container.prisma.orm.public.Guild
		.with((guilds) => options.guildId ? guilds.where({ id: options.guildId }) : guilds)
		.all();

	if (guildRecords.length === 0) {
		const elo = await getElo();
		if (elo.ok) await saveRankSnapshots(puuid, account, elo.rankHistory);
		else {
			result.eloFailed = true;
			logger.warn(`No pude consultar el rango de ${account.gameName}#${account.tagLine}.`, elo.error);
		}
		return result;
	}

	const [masteries, matches] = await Promise.all([
		container.prisma.orm.public.ChampionMastery.where({ puuid }).orderBy((mastery) => mastery.championPoints.desc()).all(),
		container.prisma.orm.public.MatchParticipant
			.where({ puuid })
			.where((participant) => participant.match.some((match) => match.queueId.in([...SR_QUEUES, ...ARAM_QUEUES])))
			.include('match')
			.orderBy((participant) => participant.match.gameStartTimestamp.desc())
			.limit(250)
			.all()
	]);

	const srMatches = matches.filter((entry) => SR_QUEUES.includes(entry.match.queueId));
	const lastHundred = srMatches.slice(0, 100);

	// Misma regla de OTP que el perfil y el ranking por campeón (OTP_RULE), para que el rol y la insignia nunca discrepen.
	const otpEarnedByStats = detectOtp(aggregateChampions(lastHundred), lastHundred.length, masteries) !== null;

	const lane = detectLane(srMatches);

	const [aramCount, soloCount, mayhemCount] = await Promise.all([
		container.prisma.orm.public.MatchParticipant
			.where({ puuid })
			.where((participant) => participant.match.some((match) => match.queueId.in(ARAM_QUEUES)))
			.aggregate((aggregate) => ({ count: aggregate.count() })),
		container.prisma.orm.public.MatchParticipant
			.where({ puuid })
			.where((participant) => participant.match.some((match) => match.queueId.eq(420)))
			.aggregate((aggregate) => ({ count: aggregate.count() })),
		container.prisma.orm.public.MatchParticipant
			.where({ puuid })
			.where((participant) => participant.match.some((match) =>
				or(match.queueId.eq(2400), match.gameMode.like('%MAYHEM%'))
			))
			.aggregate((aggregate) => ({ count: aggregate.count() }))
	]);

	// Servidores donde está la persona: ahí se publican los avisos (rachas, subidas de elo, peaks).
	const presentGuilds: Guild[] = [];

	// Rango final de la season anterior (si lo hay): define el rol "Former".
	const formerTier = await formerTierOf(puuid);

	for (const guildRecord of guildRecords) {
		// Prisma Guild is a database record.
		// Fetch the actual Discord.js Guild before managing roles or members.
		const guild = await container.client.guilds.fetch(guildRecord.id).catch(() => null);

		if (!guild) continue;

		const member = await safeFetchMember(guild, account.discordId);

		if (!member) continue;

		presentGuilds.push(guild);

		const override = await container.prisma.orm.public.OtpOverride.where({ guildId: guildRecord.id, puuid }).first();

		const otpEarned = otpEarnedByStats || Boolean(override);

		// --- ELO (Solo/Duo) role sync ---
		const elo = await getElo();
		if (elo.ok) {
			try {
				if (await syncEloRoles(guild, member, account, elo)) result.elo++;
			} catch (error) {
				reportEloFailure(account, guildRecord.id, error);
			}
		} else {
			result.eloFailed = true;
			reportEloFailure(account, guildRecord.id, elo.error);
		}

		// --- Región: la cuenta es global, así que el rol de región también se mantiene en cada servidor ---
		for (const region of Object.keys(REGIONS)) {
			const key = region;
			if (await syncRole(guild, member, key, key === account.region)) {
				result.region++;
				logRoleChange({
					userId: account.discordId,
					guildId: guildRecord.id,
					roleKey: key,
					action: key === account.region ? 'ADD' : 'REMOVE',
					reason: `Región de la cuenta: ${account.region}`,
					triggeredBy: 'AUTO'
				});
			}
		}

		// Rol "Former <tier>": el rango final de la season anterior. Se saca el que no corresponde y se da el que sí.
		for (const tier of Object.keys(ELO_TIERS)) {
			if (tier === 'Unranked') continue;
			await syncRole(guild, member, formerRoleKey(tier), tier === formerTier);
		}

		// OTP remains an independent Discord role, not a distinction.
		if (await syncRole(guild, member, 'OTP', otpEarned)) {
			result.otp++;
			logRoleChange({
				userId: account.discordId,
				guildId: guildRecord.id,
				roleKey: 'OTP',
				action: otpEarned ? 'ADD' : 'REMOVE',
				reason: 'OTP re-evaluado',
				triggeredBy: 'AUTO'
			});
		}

		// Persist the player's detected primary lane.
		await container.prisma.orm.public.PlayerGuildPreference.where({
			guildId: guildRecord.id,
			discordId: account.discordId
		}).upsert({
			create: {
				guildId: guildRecord.id,
				discordId: account.discordId,
				primaryLane: lane
			},
			update: {
				primaryLane: lane
			},
			conflictOn: ['guildId', 'discordId']
		});

		// Synchronize lane roles.
		for (const key of LANE_KEYS) {
			const shouldHave = lane === key;
			if (await syncRole(guild, member, `LANE_${key}`, shouldHave)) {
				result.lane++;
				logRoleChange({
					userId: account.discordId,
					guildId: guildRecord.id,
					roleKey: `LANE_${key}`,
					action: shouldHave ? 'ADD' : 'REMOVE',
					reason: `Lane detected: ${lane ?? 'none'}`,
					triggeredBy: 'AUTO'
				});
			}
		}

		// Only actual distinctions are awarded here.
		await award(guildRecord.id, account.discordId, 'ARAM_PLAYER', aramCount.count >= 20);
		await award(guildRecord.id, account.discordId, 'ARAM_MAYHEM_ENJOYER', mayhemCount.count >= 1);
		await award(guildRecord.id, account.discordId, 'SOLOQ_ABUSER', soloCount.count >= 50);

		result.distinctions += await syncActiveDistinctionRole(guild, member, account.discordId);
	}

	// Avisos al canal de notificaciones. Una sola vez por cuenta (no por servidor) y solo en las revisiones completas:
	// el estado que se compara es global, así que una revisión de un solo servidor se comería avisos de los demás.
	const eloRequest = requestedElo();

	// Fotos de Solo/Duo y Flex (solo si algo cambió); el cierre de season sigue usando Solo/Duo.
	if (eloRequest) {
		const elo = await eloRequest;
		if (elo.ok) {
			await saveRankSnapshots(puuid, account, elo.rankHistory);
		}
	}

	if (!options.guildId && eloRequest && presentGuilds.length > 0) {
		const elo = await eloRequest;
		if (elo.ok) {
			const rank = elo.riotTier === 'none' ? null : { tier: elo.riotTier, division: elo.division, lp: elo.lp ?? 0 };
			await observePlayer(account, rank, presentGuilds).catch((error: unknown) =>
				logger.warn(`No pude revisar los avisos de ${account.gameName}#${account.tagLine}.`, error)
			);
		}
	}

	return result;
}

/** Tier (clave de ELO_TIERS, ej. `Gold`) del rango final de la season anterior, o `null` si no hay o fue sin rango. */
async function formerTierOf(puuid: string): Promise<string | null> {
	try {
		const season = (await getCurrentSeason()) - 1;
		const final = await container.prisma.orm.public.SeasonFinal.where({ puuid, season, queue: QUEUES.SOLO }).first();
		if (!final || final.tier === UNRANKED) return null;
		return normalizeEloTier(final.tier);
	} catch (error) {
		logger.warn('No pude leer el rango final de la season anterior.', error);
		return null;
	}
}

function reportEloFailure(account: RiotAccount, guildId: string, error: unknown): void {
	logger.warn(`No se pudo sincronizar ELO para ${account.gameName}#${account.tagLine} en ${guildId}.`, error);
	logError({
		scope: 'player-automation',
		message: `ELO sync failed for ${account.gameName}#${account.tagLine}`,
		stack: error instanceof Error ? error.stack : undefined,
		context: { puuid: account.puuid, guildId },
		userId: account.discordId,
		guildId
	});
}

/**
 * Deja a la persona con el rol de elo que le corresponde y sin los demás.
 * Devuelve `true` si cambió de elo (para los logs y el resumen del cron).
 */
async function syncEloRoles(guild: Guild, member: GuildMember, account: RiotAccount, elo: Extract<EloLookup, { ok: true }>): Promise<boolean> {
	const currentTier = elo.tier;

	logger.debug(`[ELO Sync] ${account.gameName}#${account.tagLine} (${account.puuid}) - Riot tier: ${elo.riotTier} → normalized: ${currentTier}`);

	const storedRoles = await container.prisma.orm.public.GuildRole
		.where((role) => role.guildId.eq(guild.id))
		.where((role) => role.key.in([...ELO_TIER_KEYS]))
		.all();

	const roleByTier = new Map<string, Role>();
	for (const stored of storedRoles) {
		const role = await guild.roles.fetch(stored.roleId).catch(() => null);
		if (role) roleByTier.set(stored.key, role);
		else logger.warn(`[ELO Sync] Discord role ${stored.key} (${stored.roleId}) not found in guild ${guild.id}`);
	}

	if (!roleByTier.has(currentTier)) {
		logger.warn(`[ELO Sync] Role ${currentTier} not found in guild ${guild.id}; corré /setup para crearlo.`);
	}

	const previousTier =
		ELO_TIER_KEYS.find((tier) => {
			const role = roleByTier.get(tier);
			return role ? member.roles.cache.has(role.id) : false;
		}) ?? null;

	logger.debug(`[ELO Sync] Target tier: ${currentTier}, Previous: ${previousTier ?? 'none'}`);

	// Se saca todo elo que no corresponde y se da el actual.
	for (const [tier, role] of roleByTier) {
		const shouldHave = tier === currentTier;
		if (await setRole(member, role, tier, shouldHave)) {
			logRoleChange({
				userId: account.discordId,
				guildId: guild.id,
				roleKey: tier,
				action: shouldHave ? 'ADD' : 'REMOVE',
				reason: `ELO sync: ${previousTier ?? 'none'} → ${currentTier}`,
				triggeredBy: 'AUTO'
			});
			logger.info(
				`[ELO Sync] ${account.gameName}#${account.tagLine}: ${shouldHave ? 'ADDED' : 'REMOVED'} role ${tier} (target: ${currentTier})`
			);
		}
	}

	if (previousTier === currentTier) {
		logger.debug(`[ELO Sync] ${account.gameName}#${account.tagLine}: No tier change (${currentTier})`);
		return false;
	}

	logEloSync({
		puuid: account.puuid,
		guildId: guild.id,
		gameName: account.gameName,
		tagLine: account.tagLine,
		fromTier: previousTier ?? 'UNRANKED',
		toTier: currentTier,
		lp: elo.lp
	});
	logger.info(`[ELO Sync] ${account.gameName}#${account.tagLine}: Tier changed ${previousTier ?? 'UNRANKED'} → ${currentTier}`);
	return true;
}

function detectLane(
	matches: Array<{
		teamPosition: string | null;
		individualPosition: string | null;
	}>
): LaneKey | null {
	const counts: Record<LaneKey, number> = {
		TOP: 0,
		JUNGLE: 0,
		MID: 0,
		ADC: 0,
		SUPPORT: 0
	};

	for (const match of matches) {
		const position = (match.teamPosition || match.individualPosition || '').toUpperCase();

		const key = position === 'UTILITY' ? 'SUPPORT' : position === 'BOTTOM' ? 'ADC' : position === 'MIDDLE' ? 'MID' : position;

		if (LANE_KEYS.includes(key as LaneKey)) {
			counts[key as LaneKey]++;
		}
	}

	const best = LANE_KEYS.map((key) => [key, counts[key]] as const).sort((a, b) => b[1] - a[1])[0];

	const validGames = LANE_KEYS.reduce((total, key) => total + counts[key], 0);

	return validGames >= 40 && best[1] / validGames >= 0.35 ? best[0] : null;
}

async function award(guildId: string, discordId: string, key: string, earned: boolean): Promise<void> {
	const current = await container.prisma.orm.public.DistinctionAward
		.where({ guildId, discordId, key, revokedAt: null })
		.orderBy((award) => award.awardedAt.asc())
		.first();

	if (earned && !current) {
		await container.prisma.orm.public.DistinctionAward.create({ guildId, discordId, key });
	}

	if (!earned && current) {
		await container.prisma.orm.public.DistinctionAward.where({ guildId, discordId, key, revokedAt: null })
			.updateAll({ revokedAt: new Date() });
	}
}

/** Deja la distinción activa como único rol de distinción. Devuelve cuántos roles cambió. */
async function syncActiveDistinctionRole(guild: Guild, member: GuildMember, discordId: string): Promise<number> {
	const active = await container.prisma.orm.public.DistinctionAward
		.where({ guildId: guild.id, discordId, revokedAt: null })
		.where((award) => award.key.neq('OTP'))
		.orderBy((award) => award.awardedAt.asc())
		.first();

	const roles = await container.prisma.orm.public.GuildRole.where({ guildId: guild.id, kind: 'DISTINCTION' }).all();

	const desiredKey = active ? `DIST_${active.key}` : null;
	let changed = 0;

	for (const stored of roles) {
		const role = await guild.roles.fetch(stored.roleId).catch(() => null);

		if (!role) continue;

		if (await setRole(member, role, stored.key, stored.key === desiredKey)) changed++;
	}

	return changed;
}

/** Agrega o saca un rol solo si hace falta. Devuelve `true` si lo cambió; un fallo de Discord se registra y devuelve `false`. */
async function setRole(member: GuildMember, role: Role, key: string, shouldHave: boolean): Promise<boolean> {
	if (shouldHave === member.roles.cache.has(role.id)) return false;

	try {
		if (shouldHave) await member.roles.add(role, 'CapyGG: automatización');
		else await member.roles.remove(role, 'CapyGG: automatización');
		return true;
	} catch (error) {
		logger.warn(`Could not ${shouldHave ? 'add' : 'remove'} ${key}.`, error);
		return false;
	}
}

/** Busca el rol guardado para `key` en el servidor y lo agrega o saca. Devuelve `true` si lo cambió. */
export async function syncRole(guild: Guild, member: GuildMember, key: string, shouldHave: boolean): Promise<boolean> {
	const stored = await container.prisma.orm.public.GuildRole.where({ guildId: guild.id, key }).first();

	if (!stored) return false;

	const role = await guild.roles.fetch(stored.roleId).catch(() => null);

	if (!role) return false;

	return setRole(member, role, key, shouldHave);
}

async function safeFetchMember(guild: Guild, discordId: string): Promise<GuildMember | null> {
	try {
		return await guild.members.fetch(discordId);
	} catch {
		return null;
	}
}

/**
 * Re-evaluates every linked account (lane, OTP and distinction roles).
 * Meant for the periodic job: it is idempotent and only touches a role when it actually has to change.
 */
export async function refreshAllPlayerAutomation(): Promise<string> {
	const startedAt = Date.now();

	// Primero se mira si cambió la season: si sí, se cierra con las fotos que ya hay y las de esta revisión salen con la season nueva.
	let seasonNote = '';
	try {
		const season = await syncSeason();
		if (season.flipped) seasonNote = ` · season ${season.from} -> ${season.to}`;
	} catch (error) {
		logger.warn('No pude revisar el cambio de season.', error);
	}

	const accounts = await container.prisma.orm.public.RiotAccount.select('puuid', 'gameName', 'tagLine').all();
	let failed = 0;
	let eloChanges = 0;
	let regionChanges = 0;
	let otpChanges = 0;
	let laneChanges = 0;
	let distinctionChanges = 0;

	for (const account of accounts) {
		try {
			const changes = await refreshPlayerAutomation(account.puuid);
			eloChanges += changes.elo;
			regionChanges += changes.region;
			otpChanges += changes.otp;
			laneChanges += changes.lane;
			distinctionChanges += changes.distinctions;
		} catch (error) {
			failed++;
			logger.warn(`Automation failed for ${account.gameName}#${account.tagLine}.`, error);
		}
	}

	const durationMs = Date.now() - startedAt;
	const summary = `${accounts.length - failed}/${accounts.length} accounts evaluated${seasonNote} · ${failed} errors · ${eloChanges} ELO · ${regionChanges} regions · ${otpChanges} OTP · ${laneChanges} lanes · ${distinctionChanges} distinctions`;

	logCronTick({
		name: 'player-automation',
		durationMs,
		status: failed === 0 ? 'ok' : failed === accounts.length ? 'error' : 'partial',
		summary,
		details: { accounts: accounts.length, failed, eloChanges, regionChanges, otpChanges, laneChanges, distinctionChanges }
	});

	return summary;
}
