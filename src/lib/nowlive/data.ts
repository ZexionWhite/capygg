import { container } from '@sapphire/framework';
import type { Guild } from 'discord.js';
import type { RiotAccount } from '../../generated/prisma/client.js';
import { QUEUES } from '../constants.js';
import { championDisplayNames, championKeysById } from '../ddragon.js';
import { createLogger } from '../logger.js';
import { dataDragonVersion } from '../profile/assets.js';
import { cleanDisplayName, isArenaMatch } from '../profile/stats.js';
import { refreshStoredPuuid } from '../riot/account-sync.js';
import { RiotApiError, riotClient } from '../riot/client.js';
import { getQueueLabel } from '../riot/queue-labels.js';
import { isRegion } from '../types/index.js';
import type { RiotActiveGame, RiotActiveGameParticipant } from '../types/riot.js';
import type { LiveGameCard, LiveLobbyPlayer, LiveMember, LiveRank, NowLiveRenderData } from './render.js';

const log = createLogger('nowlive');

/** Cuánto se reutiliza el resultado de una consulta. Evita repetir pedidos si varias personas usan el comando seguido. */
const CACHE_TTL_MS = 45_000;
/** Después de este tiempo se deja de revisar cuentas y se muestra lo que haya. */
const CHECK_BUDGET_MS = 20_000;
/** Consultas en simultáneo (la cola de Riot igual limita el ritmo real). */
const WORKERS = 4;
/** Pausa después de un límite de uso de Riot, para no insistir. */
const RATE_LIMIT_PAUSE_MS = 30_000;
const MAX_GAMES_SHOWN = 6;
const CACHE_MAX_ENTRIES = 2_000;

const cache = new Map<string, { at: number; game: RiotActiveGame | null }>();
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
	if (game.gameQueueConfigId) return getQueueLabel(game.gameQueueConfigId);
	return game.gameMode === 'ARAM' ? 'ARAM' : 'Partida';
}

/**
 * Busca quién del servidor está jugando ahora. Con `onlyDiscordId` revisa solo a esa persona
 * y devuelve la partida completa (los 10 jugadores).
 */
export async function loadNowLive(guild: Guild, onlyDiscordId?: string): Promise<NowLiveResult> {
	const { prisma } = container;

	if (!onlyDiscordId && guild.members.cache.size < guild.memberCount) await guild.members.fetch();

	const linked: RiotAccount[] = onlyDiscordId
		? await prisma.riotAccount.findMany({ where: { discordId: onlyDiscordId } })
		: (await prisma.riotAccount.findMany()).filter((account) => guild.members.cache.has(account.discordId));

	if (linked.length === 0) return { totalAccounts: 0, unchecked: 0, data: null };

	const { games: byMember, unchecked } = await checkAll(linked);

	// Agrupa por partida: si varios del servidor juegan juntos, van en la misma tarjeta.
	const grouped = new Map<string, { game: RiotActiveGame; members: Array<{ account: RiotAccount; participant: RiotActiveGameParticipant }> }>();
	for (const account of linked) {
		const game = byMember.get(account.discordId);
		if (!game) continue;

		const riotId = `${account.gameName}#${account.tagLine}`.toLowerCase();
		const participant = game.participants.find((value) => value.puuid === account.puuid) ?? game.participants.find((value) => value.riotId?.toLowerCase() === riotId);
		if (!participant) continue;

		const key = `${account.region}:${game.gameId}`;
		const group = grouped.get(key) ?? { game, members: [] };
		group.members.push({ account, participant });
		grouped.set(key, group);
	}

	const livePlayers = [...grouped.values()].reduce((total, group) => total + group.members.length, 0);
	if (livePlayers === 0) return { totalAccounts: linked.length, unchecked, data: null };

	// Datos de apoyo: elo guardado (sin consultar a Riot de nuevo) e íconos y nombres de campeones.
	const version = await dataDragonVersion();
	const [snapshots, keys, names] = await Promise.all([
		prisma.rankSnapshot.findMany({ where: { queue: QUEUES.SOLO, puuid: { in: linked.map((account) => account.puuid) } } }),
		championKeysById(version),
		championDisplayNames(version)
	]);
	const rankByPuuid = new Map<string, LiveRank>();
	for (const snapshot of snapshots as Array<{ puuid: string; tier: string; division: string; lp: number }>) {
		if (snapshot.tier !== 'UNRANKED') rankByPuuid.set(snapshot.puuid, { tier: snapshot.tier, division: snapshot.division, lp: snapshot.lp });
	}

	const championOf = (championId: number) => {
		const key = keys.get(championId) ?? '';
		return { key, name: key ? (names.get(key) ?? key) : 'Campeón desconocido' };
	};

	const cards: Array<LiveGameCard & { sortStart: number }> = [...grouped.values()].map(({ game, members }) => {
		const arena = isArenaMatch(game.gameQueueConfigId ?? 0, game.gameMode);
		const trackedPuuids = new Set(members.map(({ account }) => account.puuid));
		const trackedIds = new Set(members.map(({ participant }) => participant.puuid ?? participant.riotId ?? ''));
		const sideOfFirst = members[0]!.participant.teamId;

		const toLobby = (participant: RiotActiveGameParticipant): LiveLobbyPlayer => {
			const champion = championOf(participant.championId);
			return {
				championKey: champion.key,
				championName: champion.name,
				riotId: participant.riotId ?? null,
				tracked: (participant.puuid !== undefined && trackedPuuids.has(participant.puuid)) || trackedIds.has(participant.puuid ?? participant.riotId ?? '')
			};
		};

		const liveMembers: LiveMember[] = members.map(({ account, participant }) => {
			const champion = championOf(participant.championId);
			return {
				displayName: cleanDisplayName(guild.members.cache.get(account.discordId)?.displayName ?? account.gameName, account.gameName),
				gameName: account.gameName,
				tagLine: account.tagLine,
				championKey: champion.key,
				championName: champion.name,
				rank: rankByPuuid.get(account.puuid) ?? null
			};
		});

		return {
			queueLabel: queueLabelOf(game, arena),
			startedAt: game.gameStartTime > 0 ? game.gameStartTime : null,
			arena,
			members: liveMembers,
			allies: arena ? [] : game.participants.filter((participant) => participant.teamId === sideOfFirst).map(toLobby),
			enemies: arena ? [] : game.participants.filter((participant) => participant.teamId !== sideOfFirst).map(toLobby),
			sortStart: game.gameStartTime > 0 ? game.gameStartTime : Number.MAX_SAFE_INTEGER
		};
	});

	// Primero donde juegan más del servidor; a igual cantidad, las que llevan más tiempo.
	cards.sort((left, right) => right.members.length - left.members.length || left.sortStart - right.sortStart);

	return {
		totalAccounts: linked.length,
		unchecked,
		data: {
			guildName: guild.name,
			games: cards.slice(0, MAX_GAMES_SHOWN).map(({ sortStart: _sortStart, ...card }) => card),
			hiddenGames: Math.max(0, cards.length - MAX_GAMES_SHOWN),
			livePlayers,
			unchecked,
			detail: Boolean(onlyDiscordId)
		}
	};
}
