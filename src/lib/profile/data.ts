import { container } from '@sapphire/framework';
import { getQueueLabel } from '../riot/queue-labels.js';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models } from '../../prisma/contract.js';
import { QUEUES } from '../constants.js';
import { createLogger } from '../logger.js';
import { syncRiotId, getSummonerRefreshingPuuid } from '../riot/account-sync.js';
import { riotClient } from '../riot/client.js';
import { syncAccountMatches } from '../riot/data-sync.js';
import type { Region } from '../types/index.js';
import type { RiotLeagueEntry } from '../types/riot.js';
import { getCurrentSeason } from '../seasons/state.js';
import { UNRANKED as SEASON_UNRANKED } from '../seasons/labels.js';
import { MATCH_ROWS, type ProfileMatchRow, type ProfilePastSeason, type ProfileRank, type ProfileRenderData } from './render.js';

/** Cuántas seasons pasadas se piden como máximo (después se achican según el espacio). */
const MAX_PAST_SEASONS = 8;
import {
	aggregateChampions,
	calculateStreak,
	cleanDisplayName,
	detectMain,
	detectOtp,
	isArenaMatch,
	killParticipation,
	performanceTag,
	pickDistinctions,
	pickPositions,
	recentRecord,
	REMAKE_MAX_SECONDS,
	splitTeams,
	SR_QUEUE_IDS,
	type MatchPlayer
} from './stats.js';

const log = createLogger('profile');
type RiotAccount = Scalars<Models.public_RiotAccount>;

const TFT_QUEUE = 'RANKED_TFT';
const RANK_QUEUES = [QUEUES.SOLO, QUEUES.FLEX, TFT_QUEUE];
const RANK_TTL_MS = 15 * 60 * 1_000;
const UNRANKED = 'UNRANKED';

/**
 * Arma todo lo que necesita la imagen del perfil a partir de la base de datos.
 * Los rangos se refrescan contra Riot si faltan o tienen más de 15 minutos.
 */
export interface ProfileDataOptions {
	region: Region;
	guildId: string | null;
	/** Nombre de la cuenta de Discord (nombre global o usuario). */
	displayName: string;
}

export async function loadProfileData(storedAccount: RiotAccount, { region, guildId, displayName }: ProfileDataOptions): Promise<ProfileRenderData> {
	const { prisma } = container;

	// El ícono, el nivel y el Riot ID cambian en Riot pero la base solo los guardaba al vincular la cuenta.
	const account = await syncRiotId(await syncSummoner(storedAccount, region), region);
	const { puuid } = account;

	// Rangos y partidas nuevas (de todos los modos) se actualizan antes de leer la base.
	const [rankRows] = await Promise.all([ensureFreshRanks(puuid, region), syncRecentMatches(account, region)]);

	const [recent, srRows, masteries, awards, otpOverride, preference] = await Promise.all([
		prisma.orm.public.MatchParticipant
			.where({ puuid })
			.include('match')
			.orderBy((participant) => participant.match.gameStartTimestamp.desc())
			.limit(30)
			.all(),
		prisma.orm.public.MatchParticipant
			.where({ puuid })
			.where((participant) => participant.match.some((match) => match.queueId.in(SR_QUEUE_IDS)))
			.orderBy((participant) => participant.match.gameStartTimestamp.desc())
			.limit(100)
			.select('championId', 'championName', 'win', 'teamPosition', 'individualPosition')
			.all(),
		prisma.orm.public.ChampionMastery.where({ puuid }).select('championId', 'championLevel', 'championPoints').all(),
		guildId
			? prisma.orm.public.DistinctionAward.where({ guildId, discordId: account.discordId, revokedAt: null })
					.orderBy((award) => award.awardedAt.asc())
					.all()
			: Promise.resolve([]),
		guildId ? prisma.orm.public.OtpOverride.where({ guildId, puuid }).first() : Promise.resolve(null),
		guildId ? prisma.orm.public.PlayerGuildPreference.where({ guildId, discordId: account.discordId }).first() : Promise.resolve(null)
	]);

	// Ranks
	const latest = new Map(rankRows.map((row) => [row.queue, row]));
	const toRank = (row: (typeof rankRows)[number] | undefined): ProfileRank | undefined =>
		row ? { tier: row.tier, division: row.division, lp: row.lp, wins: row.wins, losses: row.losses } : undefined;

	// Partidas recientes (las del historial llevan a los 10 jugadores)
	const shown = recent.slice(0, MATCH_ROWS);
	const participantRows = shown.length
		? await prisma.orm.public.MatchParticipant.where((participant) => participant.matchId.in(shown.map((entry) => entry.matchId))).all()
		: [];
	const participantsByMatch = new Map<string, MatchPlayer[]>();
	for (const row of participantRows) participantsByMatch.set(row.matchId, [...(participantsByMatch.get(row.matchId) ?? []), row]);

	const matches: ProfileMatchRow[] = shown.map((entry) => {
		const everyone = participantsByMatch.get(entry.matchId) ?? [];
		const arena = isArenaMatch(entry.match.queueId, entry.match.gameMode);
		const teams = arena ? null : splitTeams(everyone, puuid);
		const items = [entry.item0, entry.item1, entry.item2, entry.item3, entry.item4, entry.item5].filter((item): item is number => typeof item === 'number' && item > 0);

		return {
			win: entry.win,
			remake: entry.match.gameDuration < REMAKE_MAX_SECONDS,
			queueLabel: arena ? 'Arena' : getQueueLabel(entry.match.queueId, entry.match.mapId),
			durationSeconds: entry.match.gameDuration,
			startedAt: entry.match.gameStartTimestamp,
			championName: entry.championName,
			champLevel: entry.champLevel,
			kills: entry.kills,
			deaths: entry.deaths,
			assists: entry.assists,
			// Arena no tiene minions: se oculta en vez de mostrar "0 CS".
			cs: arena || (entry.totalMinionsKilled === null && entry.neutralMinionsKilled === null) ? null : (entry.totalMinionsKilled ?? 0) + (entry.neutralMinionsKilled ?? 0),
			items,
			trinket: typeof entry.item6 === 'number' && entry.item6 > 0 ? entry.item6 : null,
			spells: [entry.summoner1Id, entry.summoner2Id].filter((spell): spell is number => typeof spell === 'number' && spell > 0),
			teams: teams
				? {
						ally: teams.ally.map((player) => ({ championName: player.championName, isSelf: player.puuid === puuid })),
						enemy: teams.enemy.map((player) => ({ championName: player.championName, isSelf: false }))
					}
				: null,
			// En Arena los equipos son duos y los 16 jugadores no se comparan: no hay KP ni MVP/ACE.
			killParticipation: arena ? null : killParticipation(everyone, puuid),
			tag: arena ? null : performanceTag(everyone, puuid),
			...(arena ? { arena: { placement: entry.placement ?? null } } : {})
		};
	});

	// Los remakes no cuentan para rachas ni para el récord reciente.
	const results = recent.filter((entry) => entry.match.gameDuration >= REMAKE_MAX_SECONDS).map((entry) => entry.win);

	// Campeones, OTP, posiciones
	const champions = aggregateChampions(srRows);
	const otp = detectOtp(champions, srRows.length, masteries);
	const isOtp = otp !== null || otpOverride !== null;
	const otpChampion = otp?.championName ?? (otpOverride ? (champions.find((champion) => champion.championId === otpOverride.championId)?.championName ?? null) : null);
	const main = detectMain(champions);
	const levelByChampion = new Map(masteries.map((mastery) => [mastery.championId, mastery.championLevel]));

	const activeDistinctions = awards.map((award) => award.key);
	if (isOtp) activeDistinctions.unshift('OTP');

	const pastSeasons = await loadPastSeasons(puuid);

	return {
		displayName: cleanDisplayName(displayName, account.gameName),
		gameName: account.gameName,
		tagLine: account.tagLine,
		region: account.region,
		summonerLevel: account.summonerLevel ?? 0,
		profileIconId: account.profileIconId ?? 0,
		solo: toRank(latest.get(QUEUES.SOLO)),
		flex: toRank(latest.get(QUEUES.FLEX)),
		tft: toRank(latest.get(TFT_QUEUE) ?? rankRows.find((row) => row.queue.startsWith(TFT_QUEUE))),
		positions: pickPositions(srRows, preference?.primaryLane ?? null),
		distinctions: pickDistinctions(activeDistinctions, 3),
		isOtp,
		otpChampion,
		mainChampion: main?.championName ?? null,
		streak: calculateStreak(results),
		recent: recentRecord(results, 10),
		matches,
		pastSeasons,
		championPool: champions.slice(0, 4).map((champion) => ({
			championName: champion.championName,
			games: champion.games,
			wins: champion.wins,
			masteryLevel: levelByChampion.get(champion.championId) ?? null
		}))
	};
}

/**
 * Devuelve los snapshots de Solo/Duo, Flex y TFT. Si falta alguno o hay uno vencido, los pide a Riot
 * (con prioridad alta porque hay un usuario esperando). Si Riot falla se muestran los datos guardados.
 */
async function ensureFreshRanks(puuid: string, region: Region) {
	const { prisma } = container;
	const existing = await prisma.orm.public.RankSnapshot
		.where({ puuid })
		.orderBy((snapshot) => snapshot.createdAt.desc())
		.distinct('queue')
		.all();

	const now = Date.now();
	const fresh = RANK_QUEUES.every((queue) => {
		const row = existing.find((candidate) => candidate.queue === queue);
		return row !== undefined && now - row.createdAt.getTime() < RANK_TTL_MS;
	});
	if (fresh) return existing;

	const [league, tft] = await Promise.allSettled([
		riotClient.getLeagueEntriesByPuuid(puuid, region, 'critical'),
		riotClient.getTftLeagueEntriesByPuuid(puuid, region, 'critical')
	]);

	const createdAt = new Date();
	const rows: Array<{ puuid: string; queue: string; tier: string; division: string; lp: number; wins: number; losses: number; createdAt: Date }> = [];
	const toRow = (queue: string, entry: RiotLeagueEntry | undefined) => ({
		puuid,
		queue,
		tier: entry?.tier ?? UNRANKED,
		division: entry?.rank ?? '',
		lp: entry?.leaguePoints ?? 0,
		wins: entry?.wins ?? 0,
		losses: entry?.losses ?? 0,
		createdAt
	});

	if (league.status === 'fulfilled') {
		for (const queue of [QUEUES.SOLO, QUEUES.FLEX]) rows.push(toRow(queue, league.value.find((entry) => entry.queueType === queue)));
	} else {
		log.warn(`No pude actualizar los rangos de ${puuid.slice(0, 8)}…: ${String(league.reason)}`);
	}

	if (tft.status === 'fulfilled') {
		rows.push(toRow(TFT_QUEUE, tft.value.find((entry) => entry.queueType === TFT_QUEUE)));
	} else {
		log.debug(`No pude actualizar el rango de TFT de ${puuid.slice(0, 8)}…: ${String(tft.reason)}`);
	}

	if (!rows.length) return existing;

	await prisma.transaction(async (tx) => {
		await tx.orm.public.RankSnapshot
			.where({ puuid })
			.where((snapshot) => snapshot.queue.in(rows.map((row) => row.queue)))
			.deleteAll();
		for (const row of rows) await tx.orm.public.RankSnapshot.create(row);
	});

	return prisma.orm.public.RankSnapshot
		.where({ puuid })
		.orderBy((snapshot) => snapshot.createdAt.desc())
		.distinct('queue')
		.all();
}

const SUMMONER_TTL_MS = 10 * 60 * 1_000;
const SUMMONER_RETRY_MS = 60 * 1_000;
const lastSummonerSync = new Map<string, number>();

/** Trae el ícono y el nivel actuales de Riot (como máximo cada 10 min por cuenta) y los guarda. Nunca falla: ante un error devuelve la cuenta tal cual. */
export async function syncSummoner(account: RiotAccount, region: Region): Promise<RiotAccount> {
	const last = lastSummonerSync.get(account.puuid) ?? 0;
	if (Date.now() - last < SUMMONER_TTL_MS) return account;
	lastSummonerSync.set(account.puuid, Date.now());

	try {
		const { account: current, summoner } = await getSummonerRefreshingPuuid(account, region);
		if (current.profileIconId === summoner.profileIconId && current.summonerLevel === summoner.summonerLevel) return current;

		const updated = await container.prisma.orm.public.RiotAccount.where({ puuid: current.puuid }).updateFirst({
			profileIconId: summoner.profileIconId,
			summonerLevel: summoner.summonerLevel
		});
		if (!updated) throw new Error('Riot account disappeared during profile refresh.');
		return updated;
	} catch (error) {
		log.warn(`No pude actualizar el ícono y el nivel de ${account.gameName}#${account.tagLine}: ${String(error)}`);
		lastSummonerSync.set(account.puuid, Date.now() - SUMMONER_TTL_MS + SUMMONER_RETRY_MS);
		return account;
	}
}

const MATCH_SYNC_TTL_MS = 2 * 60 * 1_000;
const lastMatchSync = new Map<string, number>();

/**
 * Trae las partidas nuevas (cualquier modo) antes de armar el perfil, para no depender de que el cron ya haya corrido.
 * Como máximo cada 2 min por cuenta. Nunca falla: ante un error se muestra lo que ya hay guardado.
 */
async function syncRecentMatches(account: RiotAccount, region: Region): Promise<void> {
	const last = lastMatchSync.get(account.puuid) ?? 0;
	if (Date.now() - last < MATCH_SYNC_TTL_MS) return;
	lastMatchSync.set(account.puuid, Date.now());

	try {
		const { stored, errors } = await syncAccountMatches(account, region, 'critical', 10);
		if (stored > 0 || errors > 0) log.debug(`Partidas de ${account.gameName}#${account.tagLine}: ${stored} nuevas, ${errors} con error.`);
	} catch (error) {
		log.warn(`No pude sincronizar las partidas de ${account.gameName}#${account.tagLine}: ${String(error)}`);
	}
}

/** Seasons ya cerradas con rango (las sin rango se guardan pero no se muestran), de la más vieja a la más nueva. */
async function loadPastSeasons(puuid: string): Promise<ProfilePastSeason[]> {
	try {
		const current = await getCurrentSeason();
		const finals = await container.prisma.orm.public.SeasonFinal
			.where({ puuid, queue: QUEUES.SOLO })
			.where((final) => final.season.lt(current))
			.where((final) => final.tier.neq(SEASON_UNRANKED))
			.orderBy((final) => final.season.desc())
			.limit(MAX_PAST_SEASONS)
			.select('season', 'tier', 'division')
			.all();
		return finals.reverse();
	} catch (error) {
		// Un fallo acá (por ejemplo, la migración todavía sin aplicar) no debe romper el perfil.
		container.logger.warn('No pude cargar las seasons pasadas del perfil.', error);
		return [];
	}
}
