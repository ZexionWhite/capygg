import { container } from '@sapphire/framework';
import type { Guild } from 'discord.js';
import type { MatchParticipant, MatchRecord, RiotAccount } from '../../generated/prisma/client.js';
import { normalizeLane, REMAKE_MAX_SECONDS, isArenaMatch } from '../profile/stats.js';
import { COUNTABLE_QUEUE_IDS } from './catalog.js';
import { loadFreeChampions } from './champions.js';
import { assignPositions, evaluateChallenge, generateWeek } from './engine.js';
import type { ChallengeMatch, ChallengeParams, ChallengeParticipant, EvalContext } from './types.js';
import { weekRange } from './time.js';

/** Una partida puede durar bastante: se busca desde unas horas antes del inicio de la semana. */
const LOOKBACK_MS = 6 * 60 * 60 * 1_000;
const CHUNK = 400;

export interface WeekChallenge {
	id: number;
	slot: number;
	template: string;
	params: ChallengeParams;
	target: number;
	basePoints: number;
}

export interface WeekWithChallenges {
	id: number;
	guildId: string;
	weekStart: Date;
	weekEnd: Date;
	challenges: WeekChallenge[];
}

function parseParams(raw: string): ChallengeParams {
	try {
		return JSON.parse(raw) as ChallengeParams;
	} catch {
		return {};
	}
}

type WeekRow = { id: number; guildId: string; weekStart: Date; weekEnd: Date; challenges: Array<{ id: number; slot: number; template: string; params: string; target: number; basePoints: number }> };

function toWeek(row: WeekRow): WeekWithChallenges {
	return {
		id: row.id,
		guildId: row.guildId,
		weekStart: row.weekStart,
		weekEnd: row.weekEnd,
		challenges: [...row.challenges].sort((left, right) => left.slot - right.slot).map((challenge) => ({ ...challenge, params: parseParams(challenge.params) }))
	};
}

/** Semana actual del servidor. Si todavía no existe, se arma con desafíos nuevos. */
export async function ensureWeek(guildId: string, now: Date = new Date()): Promise<WeekWithChallenges> {
	const { prisma } = container;
	const { start, end } = weekRange(now);

	const existing = await prisma.challengeWeek.findUnique({ where: { guildId_weekStart: { guildId, weekStart: start } }, include: { challenges: true } });
	if (existing) return toWeek(existing);

	const previous = await prisma.challengeWeek.findFirst({ where: { guildId, weekStart: { lt: start } }, orderBy: { weekStart: 'desc' }, include: { challenges: true } });
	const specs = generateWeek({ previousTemplates: new Set(previous?.challenges.map((challenge) => challenge.template) ?? []), champions: await loadFreeChampions() });

	try {
		const created = await prisma.challengeWeek.create({
			data: {
				guildId,
				weekStart: start,
				weekEnd: end,
				challenges: { create: specs.map((spec) => ({ slot: spec.slot, template: spec.template, params: JSON.stringify(spec.params), target: spec.target, basePoints: spec.basePoints })) }
			},
			include: { challenges: true }
		});
		return toWeek(created);
	} catch (error) {
		// Si otra ejecución la creó justo antes, se usa esa.
		const raced = await prisma.challengeWeek.findUnique({ where: { guildId_weekStart: { guildId, weekStart: start } }, include: { challenges: true } });
		if (raced) return toWeek(raced);
		throw error;
	}
}

/** Cuentas vinculadas de los miembros del servidor. */
export async function loadGuildAccounts(guild: Guild): Promise<RiotAccount[]> {
	if (guild.members.cache.size < guild.memberCount) await guild.members.fetch();
	return (await container.prisma.riotAccount.findMany()).filter((account) => guild.members.cache.has(account.discordId));
}

function toParticipant(row: MatchParticipant): ChallengeParticipant {
	return {
		puuid: row.puuid,
		championId: row.championId,
		championName: row.championName,
		teamId: row.teamId,
		lane: normalizeLane(row.teamPosition) ?? normalizeLane(row.individualPosition),
		win: row.win,
		kills: row.kills,
		deaths: row.deaths,
		assists: row.assists,
		damage: row.totalDamageDealtToChampions,
		visionScore: row.visionScore,
		cs: row.totalMinionsKilled === null && row.neutralMinionsKilled === null ? null : (row.totalMinionsKilled ?? 0) + (row.neutralMinionsKilled ?? 0),
		placement: row.placement
	};
}

/** Partidas de la semana de cada persona (solo las que terminaron dentro de la semana y no son remakes). */
export async function loadWeekMatches(accounts: readonly RiotAccount[], week: Pick<WeekWithChallenges, 'weekStart' | 'weekEnd'>): Promise<Map<string, ChallengeMatch[]>> {
	const { prisma } = container;
	const byDiscord = new Map<string, ChallengeMatch[]>();
	if (accounts.length === 0) return byDiscord;

	const discordByPuuid = new Map(accounts.map((account) => [account.puuid, account.discordId]));
	const mine: Array<MatchParticipant & { match: MatchRecord }> = await prisma.matchParticipant.findMany({
		where: {
			puuid: { in: accounts.map((account) => account.puuid) },
			match: {
				// Arena también se reconoce por su modo de juego: si Riot cambia el ID de la cola, igual cuenta.
				OR: [{ queueId: { in: [...COUNTABLE_QUEUE_IDS] } }, { gameMode: 'CHERRY' }],
				gameStartTimestamp: { gte: new Date(week.weekStart.getTime() - LOOKBACK_MS), lt: week.weekEnd }
			}
		},
		include: { match: true }
	});

	const inWeek = mine.filter((row) => {
		const endedAt = row.match.gameStartTimestamp.getTime() + row.match.gameDuration * 1_000;
		return endedAt >= week.weekStart.getTime() && endedAt < week.weekEnd.getTime() && row.match.gameDuration >= REMAKE_MAX_SECONDS;
	});
	if (inWeek.length === 0) return byDiscord;

	// Compañeros de equipo de cada partida (no hace falta en Arena).
	const needTeams = [...new Set(inWeek.filter((row) => !isArenaMatch(row.match.queueId, row.match.gameMode)).map((row) => row.matchId))];
	const participantsByMatch = new Map<string, MatchParticipant[]>();
	for (let index = 0; index < needTeams.length; index += CHUNK) {
		const rows = await prisma.matchParticipant.findMany({ where: { matchId: { in: needTeams.slice(index, index + CHUNK) } } });
		for (const row of rows) participantsByMatch.set(row.matchId, [...(participantsByMatch.get(row.matchId) ?? []), row]);
	}

	for (const row of inWeek) {
		const discordId = discordByPuuid.get(row.puuid);
		if (!discordId) continue;

		const arena = isArenaMatch(row.match.queueId, row.match.gameMode);
		const me = toParticipant(row);
		const team = arena ? [] : (participantsByMatch.get(row.matchId) ?? []).filter((mate) => mate.teamId === row.teamId).map(toParticipant);

		const match: ChallengeMatch = {
			matchId: row.matchId,
			endedAt: new Date(row.match.gameStartTimestamp.getTime() + row.match.gameDuration * 1_000),
			queueId: row.match.queueId,
			gameMode: row.match.gameMode,
			durationSec: row.match.gameDuration,
			me,
			team: team.length > 0 ? team : arena ? [] : [me]
		};
		byDiscord.set(discordId, [...(byDiscord.get(discordId) ?? []), match]);
	}

	return byDiscord;
}

export interface NewCompletion {
	progressId: number;
	challengeId: number;
	discordId: string;
	position: number;
	points: number;
	completedAt: Date;
}

/**
 * Calcula el avance de todos en cada desafío y lo guarda. Las posiciones y los puntos se recalculan siempre
 * a partir de la hora en que terminó cada partida, así que no dependen del orden en que el bot las detectó.
 * Devuelve las finalizaciones que todavía no se anunciaron.
 */
export async function syncProgress(week: WeekWithChallenges, accounts: readonly RiotAccount[], matchesByMember: ReadonlyMap<string, ChallengeMatch[]>): Promise<NewCompletion[]> {
	const { prisma } = container;
	const context: EvalContext = { serverPuuids: new Set(accounts.map((account) => account.puuid)) };
	const pending: NewCompletion[] = [];

	for (const challenge of week.challenges) {
		const existingRows = await prisma.challengeProgress.findMany({ where: { challengeId: challenge.id } });
		const existing = new Map(existingRows.map((row) => [row.discordId, row]));

		const results = accounts.map((account) => ({ discordId: account.discordId, result: evaluateChallenge(challenge, matchesByMember.get(account.discordId) ?? [], context) }));

		const placements = new Map(
			assignPositions(results.filter((entry) => entry.result.completedAt).map((entry) => ({ discordId: entry.discordId, completedAt: entry.result.completedAt!, matchId: entry.result.completedMatchId ?? '' }))).map((placement) => [placement.discordId, placement])
		);

		for (const { discordId, result } of results) {
			const placement = placements.get(discordId);
			const desired = {
				progress: result.progress,
				completedAt: result.completedAt,
				position: placement?.position ?? null,
				points: placement ? challenge.basePoints + placement.bonus : 0
			};

			const current = existing.get(discordId);
			if (!current && desired.progress === 0) continue;

			const unchanged =
				current &&
				current.progress === desired.progress &&
				current.completedAt?.getTime() === desired.completedAt?.getTime() &&
				current.position === desired.position &&
				current.points === desired.points;

			const row = unchanged
				? current
				: current
					? await prisma.challengeProgress.update({ where: { id: current.id }, data: desired })
					: await prisma.challengeProgress.create({ data: { challengeId: challenge.id, discordId, ...desired } });

			if (row && row.completedAt && !row.announced) {
				pending.push({ progressId: row.id, challengeId: challenge.id, discordId, position: row.position ?? 0, points: row.points, completedAt: row.completedAt });
			}
		}
	}

	return pending.sort((left, right) => left.completedAt.getTime() - right.completedAt.getTime());
}

export async function markAnnounced(progressIds: readonly number[]): Promise<void> {
	if (progressIds.length === 0) return;
	await container.prisma.challengeProgress.updateMany({ where: { id: { in: [...progressIds] } }, data: { announced: true } });
}

/* -------------------------------------------------------------------------- */
/*  Consultas para los renders                                                 */
/* -------------------------------------------------------------------------- */

export interface ProgressRow {
	challengeId: number;
	discordId: string;
	progress: number;
	completedAt: Date | null;
	position: number | null;
	points: number;
}

export async function loadWeekProgress(week: WeekWithChallenges): Promise<ProgressRow[]> {
	return container.prisma.challengeProgress.findMany({
		where: { challengeId: { in: week.challenges.map((challenge) => challenge.id) } },
		select: { challengeId: true, discordId: true, progress: true, completedAt: true, position: true, points: true }
	});
}

export interface RankingRow {
	discordId: string;
	points: number;
	completed: number;
	/** Veces que llegó entre los 3 primeros a un desafío. */
	podiums: number;
	lastCompletedAt: Date;
}

/** Puntos de un mes. Cada punto cuenta en el mes en que terminó la partida que lo consiguió. */
export async function monthlyRanking(guildId: string, range: { start: Date; end: Date }): Promise<RankingRow[]> {
	const rows = await container.prisma.challengeProgress.findMany({
		where: { points: { gt: 0 }, completedAt: { gte: range.start, lt: range.end }, challenge: { week: { guildId } } },
		select: { discordId: true, points: true, position: true, completedAt: true }
	});

	const totals = new Map<string, RankingRow>();
	for (const row of rows) {
		if (!row.completedAt) continue;
		const entry = totals.get(row.discordId) ?? { discordId: row.discordId, points: 0, completed: 0, podiums: 0, lastCompletedAt: row.completedAt };
		entry.points += row.points;
		entry.completed += 1;
		if (row.position !== null && row.position <= 3) entry.podiums += 1;
		if (row.completedAt > entry.lastCompletedAt) entry.lastCompletedAt = row.completedAt;
		totals.set(row.discordId, entry);
	}

	// Más puntos primero; a igual puntaje, más desafíos y después quien llegó antes a ese total.
	return [...totals.values()].sort((left, right) => right.points - left.points || right.completed - left.completed || left.lastCompletedAt.getTime() - right.lastCompletedAt.getTime() || left.discordId.localeCompare(right.discordId));
}
