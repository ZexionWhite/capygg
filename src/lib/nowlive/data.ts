import { container } from '@sapphire/framework';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Guild } from 'discord.js';
import type { Models } from '../../prisma/contract.js';
import { QUEUES } from '../constants.js';
import { championDisplayNames, championKeysById, championTagsById } from '../ddragon.js';
import { createLogger } from '../logger.js';
import { dataDragonVersion } from '../profile/assets.js';
import { cleanDisplayName, isArenaMatch, SR_QUEUE_IDS } from '../profile/stats.js';
import { refreshStoredPuuid } from '../riot/account-sync.js';
import { RiotApiError, riotClient } from '../riot/client.js';
import { getQueueLabel } from '../riot/queue-labels.js';
import { isRegion, type Region } from '../types/index.js';
import type { RiotActiveGame, RiotActiveGameParticipant } from '../types/riot.js';
import { averageRank } from './elo.js';
import { assignTeamPositions, hasSmite, loadChampionPositionCounts, loadPlayerPositionCounts, type Position } from './positions.js';
import type { LiveGameCard, LivePlayer, LiveRank, NowLiveRenderData } from './render.js';

const log = createLogger('nowlive');

/** Cuánto se reutiliza el resultado de una consulta. Evita repetir pedidos si varias personas usan el comando seguido. */
const CACHE_TTL_MS = 45_000;
/** Después de este tiempo se deja de revisar cuentas y se muestra lo que haya. */
const CHECK_BUDGET_MS = 20_000;
/** Consultas en simultáneo (la cola de Riot igual limita el ritmo real). */
const WORKERS = 4;
/** Pausa después de un límite de uso de Riot, para no insistir. */
const RATE_LIMIT_PAUSE_MS = 30_000;
/** Partidas que entran en la lista. Cada una pide el elo de sus 10 jugadores, así que no conviene que sean muchas. */
const MAX_GAMES_SHOWN = 4;
const CACHE_MAX_ENTRIES = 2_000;
/** El elo de los jugadores se reutiliza este tiempo: cambia poco y cada consulta cuenta para el límite de Riot. */
const RANK_TTL_MS = 20 * 60_000;
/** Tiempo máximo para pedir los elos de una tanda; los que no lleguen quedan como "desconocido" y no entran en el promedio. */
const RANK_BUDGET_MS = 8_000;
/** Con menos jugadores con rango que esto no se muestra un promedio (no diría nada). */
const MIN_PLAYERS_FOR_AVERAGE = 3;

type RiotAccount = Scalars<Models.public_RiotAccount>;

const cache = new Map<string, { at: number; game: RiotActiveGame | null }>();
const rankCache = new Map<string, { at: number; rank: LiveRank | null }>();
const inflight = new Map<string, Promise<RiotActiveGame | null | undefined>>();
let pausedUntil = 0;

/* -------------------------------------------------------------------------- */
/*  Consulta a Riot                                                            */
/* -------------------------------------------------------------------------- */

/** `undefined` significa que no se pudo consultar (distinto de `null`, que es "no está jugando"). */
function checkAccount(account: RiotAccount): Promise<RiotActiveGame | null | undefined> {
	const cached = cache.get(account.puuid);
	if (cached && Date.now() - cached.at < CACHE_TTL_MS) return Promise.resolve(cached.game);
	if (Date.now() < pausedUntil) return Promise.resolve(undefined);

	const pending = inflight.get(account.puuid);
	if (pending) return pending;

	const promise = fetchActiveGame(account).finally(() => inflight.delete(account.puuid));
	inflight.set(account.puuid, promise);
	return promise;
}

async function fetchActiveGame(account: RiotAccount): Promise<RiotActiveGame | null | undefined> {
	if (!isRegion(account.region)) return undefined;
	const region = account.region;

	try {
		let current = account;
		const game = await riotClient.getActiveGameByPuuid(current.puuid, region).catch(async (error: unknown) => {
			if (!(error instanceof RiotApiError) || error.kind !== 'INVALID_PUUID') throw error;
			current = await refreshStoredPuuid(account, region);
			return riotClient.getActiveGameByPuuid(current.puuid, region);
		});

		if (cache.size >= CACHE_MAX_ENTRIES) pruneCache();
		cache.set(current.puuid, { at: Date.now(), game });
		return game;
	} catch (error) {
		if (error instanceof RiotApiError && error.kind === 'RATE_LIMITED') pausedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
		log.warn(`No pude consultar la partida de ${account.gameName}#${account.tagLine}: ${String(error)}`);
		return undefined;
	}
}

function pruneCache(): void {
	const now = Date.now();
	for (const [puuid, entry] of cache) if (now - entry.at >= CACHE_TTL_MS) cache.delete(puuid);
	if (cache.size >= CACHE_MAX_ENTRIES) cache.clear();
}

/** Revisa todas las cuentas con unos pocos pedidos en paralelo y corta al pasar el tiempo máximo. */
async function checkAll(accounts: RiotAccount[]): Promise<{ games: Map<string, RiotActiveGame | null>; unchecked: number }> {
	const games = new Map<string, RiotActiveGame | null>();
	const deadline = Date.now() + CHECK_BUDGET_MS;
	let next = 0;
	let unchecked = 0;

	const worker = async () => {
		while (next < accounts.length) {
			const account = accounts[next++]!;
			if (Date.now() > deadline) {
				unchecked++;
				continue;
			}

			const game = await checkAccount(account);
			if (game === undefined) unchecked++;
			else games.set(account.discordId, game);
		}
	};

	await Promise.all(Array.from({ length: Math.min(WORKERS, accounts.length) }, worker));
	return { games, unchecked };
}

/* -------------------------------------------------------------------------- */
/*  Elo de los jugadores del lobby                                             */
/* -------------------------------------------------------------------------- */

interface RankTarget {
	puuid: string;
	region: Region;
	queue: string;
}

const rankKey = (puuid: string, queue: string) => `${queue}:${puuid}`;

function pruneRankCache(): void {
	const now = Date.now();
	for (const [key, entry] of rankCache) if (now - entry.at >= RANK_TTL_MS) rankCache.delete(key);
	if (rankCache.size >= CACHE_MAX_ENTRIES) rankCache.clear();
}

/**
 * Pide a Riot el rango de cada jugador (con unos pocos pedidos en paralelo y un tiempo máximo).
 * El resultado tiene `null` para "sin rango" y no tiene la clave de los que no se pudieron consultar.
 */
async function lookupRanks(targets: readonly RankTarget[]): Promise<Map<string, LiveRank | null>> {
	const results = new Map<string, LiveRank | null>();
	const pending: RankTarget[] = [];
	const seen = new Set<string>();

	for (const target of targets) {
		const key = rankKey(target.puuid, target.queue);
		if (seen.has(key)) continue;
		seen.add(key);

		const cached = rankCache.get(key);
		if (cached && Date.now() - cached.at < RANK_TTL_MS) results.set(key, cached.rank);
		else pending.push(target);
	}

	const deadline = Date.now() + RANK_BUDGET_MS;
	let next = 0;

	const worker = async () => {
		while (next < pending.length) {
			const target = pending[next++]!;
			if (Date.now() > deadline || Date.now() < pausedUntil) continue;

			try {
				const entries = await riotClient.getLeagueEntriesByPuuid(target.puuid, target.region, 'normal');
				const entry = entries.find((value) => value.queueType === target.queue);
				const rank: LiveRank | null = entry ? { tier: entry.tier, division: entry.rank, lp: entry.leaguePoints } : null;

				if (rankCache.size >= CACHE_MAX_ENTRIES) pruneRankCache();
				const key = rankKey(target.puuid, target.queue);
				rankCache.set(key, { at: Date.now(), rank });
				results.set(key, rank);
			} catch (error) {
				if (error instanceof RiotApiError && error.kind === 'RATE_LIMITED') pausedUntil = Date.now() + RATE_LIMIT_PAUSE_MS;
				log.warn(`No pude consultar el rango de ${target.puuid.slice(0, 8)}…: ${String(error)}`);
			}
		}
	};

	await Promise.all(Array.from({ length: Math.min(WORKERS, pending.length) }, worker));
	return results;
}

/* -------------------------------------------------------------------------- */
/*  Armado de los datos                                                        */
/* -------------------------------------------------------------------------- */

export interface NowLiveResult {
	/** Cuentas vinculadas que se intentaron revisar. */
	totalAccounts: number;
	unchecked: number;
	/** `null` si nadie está en partida. */
	data: NowLiveRenderData | null;
}

function queueLabelOf(game: RiotActiveGame, arena: boolean): string {
	if (arena) return 'Arena';
	if (game.gameType === 'CUSTOM_GAME' || game.gameQueueConfigId === 0) return 'Personalizada';
	if (game.gameQueueConfigId) return getQueueLabel(game.gameQueueConfigId, game.mapId);
	return game.gameMode === 'ARAM' ? 'ARAM' : 'Partida';
}

/** Solo la grieta tiene líneas: las colas clásicas y las personalizadas 5v5 de la grieta. */
function isRiftGame(game: RiotActiveGame, arena: boolean): boolean {
	if (arena) return false;
	return SR_QUEUE_IDS.includes(game.gameQueueConfigId ?? -1) || (game.mapId === 11 && game.gameMode === 'CLASSIC');
}

/** En Flex se muestra el rango de Flex; en el resto, el de Solo/Duo. */
const rankQueueOf = (game: RiotActiveGame): string => (game.gameQueueConfigId === 440 ? QUEUES.FLEX : QUEUES.SOLO);

function splitRiotId(riotId: string | undefined): { gameName: string | null; tagLine: string | null } {
	if (!riotId) return { gameName: null, tagLine: null };
	const hash = riotId.lastIndexOf('#');
	return hash === -1 ? { gameName: riotId, tagLine: null } : { gameName: riotId.slice(0, hash), tagLine: riotId.slice(hash + 1) };
}

interface TrackedMember {
	account: RiotAccount;
	participant: RiotActiveGameParticipant;
}

interface GameGroup {
	game: RiotActiveGame;
	region: Region;
	/** Por Discord ID. En el orden en que se fueron encontrando. */
	members: Map<string, TrackedMember>;
}

/** El participante de una partida que corresponde a una cuenta (por PUUID o, si no vino, por Riot ID). */
function participantOf(game: RiotActiveGame, account: RiotAccount): RiotActiveGameParticipant | undefined {
	const riotId = `${account.gameName}#${account.tagLine}`.toLowerCase();
	return game.participants.find((value) => value.puuid === account.puuid) ?? game.participants.find((value) => value.riotId?.toLowerCase() === riotId);
}

/**
 * Busca quién del servidor está jugando ahora. Con `onlyDiscordId` revisa solo a esa persona
 * y devuelve la partida completa (los 10 jugadores).
 *
 * En cualquiera de los dos modos, todos los usuarios del bot que estén en la misma partida salen como tales
 * (con su nombre de Discord), aunque no se los haya consultado a ellos.
 */
export async function loadNowLive(guild: Guild, onlyDiscordId?: string): Promise<NowLiveResult> {
	const { prisma } = container;

	if (!onlyDiscordId && guild.members.cache.size < guild.memberCount) await guild.members.fetch();

	const linked: RiotAccount[] = onlyDiscordId
		? await prisma.orm.public.RiotAccount.where({ discordId: onlyDiscordId }).all()
		: (await prisma.orm.public.RiotAccount.all()).filter((account) => guild.members.cache.has(account.discordId));

	if (linked.length === 0) return { totalAccounts: 0, unchecked: 0, data: null };

	const { games: byMember, unchecked } = await checkAll(linked);

	// Agrupa por partida: si varios del servidor juegan juntos, van en la misma tarjeta.
	const groups = new Map<string, GameGroup>();
	for (const account of linked) {
		const game = byMember.get(account.discordId);
		if (!game || !isRegion(account.region)) continue;

		const participant = participantOf(game, account);
		if (!participant) continue;

		const key = `${account.region}:${game.gameId}`;
		const group = groups.get(key) ?? { game, region: account.region, members: new Map() };
		group.members.set(account.discordId, { account, participant });
		groups.set(key, group);
	}

	if (groups.size === 0) return { totalAccounts: linked.length, unchecked, data: null };

	// Primero donde juegan más del servidor; a igual cantidad, las que llevan más tiempo.
	const startOf = (group: GameGroup) => (group.game.gameStartTime > 0 ? group.game.gameStartTime : Number.MAX_SAFE_INTEGER);
	const ordered = [...groups.values()].sort((left, right) => right.members.size - left.members.size || startOf(left) - startOf(right));
	const shown = ordered.slice(0, MAX_GAMES_SHOWN);

	await addCompanions(guild, shown);

	// Cuántos miembros hay en total (incluye las partidas que no entran en la imagen).
	const livePlayers = ordered.reduce((total, group) => total + group.members.size, 0);

	const cards = await buildCards(guild, shown, onlyDiscordId);

	return {
		totalAccounts: linked.length,
		unchecked,
		data: {
			guildName: guild.name,
			games: cards,
			hiddenGames: Math.max(0, ordered.length - shown.length),
			livePlayers,
			unchecked,
			detail: Boolean(onlyDiscordId)
		}
	};
}

/**
 * Suma a cada partida a los demás usuarios del bot que están en ella pero no se consultaron
 * (por ejemplo al pedir a una sola persona, o si Riot cortó la revisión por límite de uso).
 */
async function addCompanions(guild: Guild, groups: readonly GameGroup[]): Promise<void> {
	const puuids = new Set<string>();
	for (const group of groups) for (const participant of group.game.participants) if (participant.puuid) puuids.add(participant.puuid);
	if (puuids.size === 0) return;

	const accounts = await container.prisma.orm.public.RiotAccount.where((account) => account.puuid.in([...puuids])).all();

	for (const account of accounts) {
		const member = guild.members.cache.get(account.discordId) ?? (await guild.members.fetch(account.discordId).catch(() => null));
		if (!member) continue;

		for (const group of groups) {
			if (group.members.has(account.discordId)) continue;
			const participant = group.game.participants.find((value) => value.puuid === account.puuid);
			if (participant) group.members.set(account.discordId, { account, participant });
		}
	}
}

async function buildCards(guild: Guild, groups: readonly GameGroup[], onlyDiscordId: string | undefined): Promise<LiveGameCard[]> {
	const { prisma } = container;
	const version = await dataDragonVersion();

	const allPuuids = new Set<string>();
	for (const group of groups) for (const participant of group.game.participants) if (participant.puuid) allPuuids.add(participant.puuid);

	// Datos de apoyo: nombres e íconos de campeones, clases (para estimar líneas) y el elo que el bot ya tenía guardado.
	const [snapshots, keys, names, tags, championCounts, playerCounts] = await Promise.all([
		prisma.orm.public.RankSnapshot
			.where((snapshot) => snapshot.queue.in([QUEUES.SOLO, QUEUES.FLEX]))
			.where((snapshot) => snapshot.puuid.in([...allPuuids]))
			.all(),
		championKeysById(version),
		championDisplayNames(version),
		championTagsById(version),
		loadChampionPositionCounts(),
		loadPlayerPositionCounts([...allPuuids])
	]);

	const stored = new Map<string, LiveRank | null>();
	for (const snapshot of snapshots) {
		stored.set(rankKey(snapshot.puuid, snapshot.queue), snapshot.tier === 'UNRANKED' ? null : { tier: snapshot.tier, division: snapshot.division, lp: snapshot.lp });
	}

	// Quién no tiene elo guardado se consulta a Riot (todo junto, con un tiempo máximo).
	const targets: RankTarget[] = [];
	for (const group of groups) {
		if (isArenaMatch(group.game.gameQueueConfigId ?? 0, group.game.gameMode)) continue;
		const queue = rankQueueOf(group.game);
		for (const participant of group.game.participants) {
			if (participant.bot || !participant.puuid || stored.has(rankKey(participant.puuid, queue))) continue;
			targets.push({ puuid: participant.puuid, region: group.region, queue });
		}
	}
	const fetched = await lookupRanks(targets);

	const championOf = (championId: number) => {
		const key = keys.get(championId) ?? '';
		return { key, name: key ? (names.get(key) ?? key) : 'Campeón desconocido' };
	};

	return groups.map((group) => {
		const { game } = group;
		const arena = isArenaMatch(game.gameQueueConfigId ?? 0, game.gameMode);
		const queue = rankQueueOf(game);
		const firstMember = (onlyDiscordId ? group.members.get(onlyDiscordId) : undefined) ?? [...group.members.values()][0]!;
		const trackedByPuuid = new Map([...group.members.values()].map((member) => [member.account.puuid, member]));

		const rankOf = (puuid: string | undefined): { rank: LiveRank | null; known: boolean } => {
			// En Arena no se consulta a Riot: solo sale el rango que el bot ya tenía guardado de sus usuarios.
			if (!puuid) return { rank: null, known: false };
			const key = rankKey(puuid, queue);
			const value = stored.has(key) ? stored.get(key) : fetched.get(key);
			return value === undefined ? { rank: null, known: false } : { rank: value, known: true };
		};

		const toPlayer = (participant: RiotActiveGameParticipant): LivePlayer => {
			const champion = championOf(participant.championId);
			const tracked = (participant.puuid ? trackedByPuuid.get(participant.puuid) : undefined) ?? [...group.members.values()].find((member) => member.participant === participant);
			const parsed = splitRiotId(participant.riotId);
			const { rank, known } = rankOf(participant.puuid);

			return {
				championKey: champion.key,
				championName: champion.name,
				gameName: tracked ? tracked.account.gameName : participant.bot ? null : parsed.gameName,
				tagLine: tracked ? tracked.account.tagLine : parsed.tagLine,
				discordName: tracked ? cleanDisplayName(guild.members.cache.get(tracked.account.discordId)?.displayName ?? tracked.account.gameName, tracked.account.gameName) : null,
				tracked: Boolean(tracked),
				aiBot: Boolean(participant.bot),
				rank,
				rankKnown: known,
				position: null
			};
		};

		// Líneas estimadas por equipo (solo en la grieta).
		const positioned = new Map<RiotActiveGameParticipant, Position>();
		if (isRiftGame(game, arena)) {
			for (const teamId of new Set(game.participants.map((participant) => participant.teamId))) {
				const team = game.participants.filter((participant) => participant.teamId === teamId);
				const positions = assignTeamPositions(
					team.map((participant) => ({ championId: participant.championId, smite: hasSmite(participant), history: participant.puuid ? playerCounts.get(participant.puuid) : undefined })),
					{ champions: championCounts, tags }
				);
				team.forEach((participant, index) => {
					const position = positions[index];
					if (position) positioned.set(participant, position);
				});
			}
		}

		const lobbyOf = (participants: RiotActiveGameParticipant[]): LivePlayer[] =>
			participants
				.map((participant) => ({ participant, player: { ...toPlayer(participant), position: positioned.get(participant) ?? null } }))
				.sort((left, right) => positionOrder(left.player.position) - positionOrder(right.player.position))
				.map(({ player }) => player);

		const sideOfFirst = firstMember.participant.teamId;
		const allies = arena ? [] : lobbyOf(game.participants.filter((participant) => participant.teamId === sideOfFirst));
		const enemies = arena ? [] : lobbyOf(game.participants.filter((participant) => participant.teamId !== sideOfFirst));

		// Usuarios del bot: el consultado primero y después el resto en el orden de la partida.
		const members = [...group.members.values()]
			.sort((left, right) => Number(right === firstMember) - Number(left === firstMember))
			.map(({ participant }) => ({ ...toPlayer(participant), position: positioned.get(participant) ?? null }));

		const average = averageRank([...allies, ...enemies].map((player) => player.rank));

		return {
			queueLabel: queueLabelOf(game, arena),
			startedAt: game.gameStartTime > 0 ? game.gameStartTime : null,
			arena,
			members,
			allies,
			enemies,
			average: average && average.players >= MIN_PLAYERS_FOR_AVERAGE ? average : null
		};
	});
}

const POSITION_ORDER: Record<Position, number> = { TOP: 0, JUNGLE: 1, MIDDLE: 2, BOTTOM: 3, UTILITY: 4 };

/** Orden de las líneas en el lobby; sin línea queda en el orden original (el sort de JS es estable). */
function positionOrder(position: Position | null): number {
	return position ? POSITION_ORDER[position] : 0;
}
