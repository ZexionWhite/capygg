import { and, or } from '@prisma/orm-postgres/orm-client';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models } from '../../prisma/contract.js';
import { db } from '../../prisma/db.js';
import { createLogger } from '../logger.js';
import { isRegion } from '../types/index.js';
import type { Region } from '../types/index.js';
import type { RiotChampionMastery, RiotMatchParticipant } from '../types/riot.js';
import { refreshStoredPuuid } from './account-sync.js';
import { isArenaMatch } from '../profile/stats.js';
import { RiotApiError, riotClient } from './client.js';
import { getQueueLabel } from './queue-labels.js';
import type { RiotRequestPriority } from './request-queue.js';
import { extractTimelineRecords, InvalidTimelineStorageError } from './timeline-storage.js';
import {
	enqueueBehaviorBackfillPage,
	enqueueBehaviorForMatch,
	processOnePlayerBehavior,
	summarizePlayerBehaviorBackfill
} from './behavior-storage.js';

const logger = createLogger('riot.data-sync');
type RiotAccount = Scalars<Models.public_RiotAccount>;
/**
 * Un poco menos que el intervalo de cada cron (6 h y 10 min). `masterySyncedAt` / `matchesSyncedAt` se guardan al terminar
 * cada cuenta, unos segundos después del tick: con un TTL igual al intervalo el tick siguiente siempre la veía "fresca" y
 * la salteaba, y en la práctica se sincronizaba la mitad de seguido.
 */
const MASTERY_TTL_MS = 5 * 60 * 60 * 1_000;
const MATCH_TTL_MS = 5 * 60 * 1_000;
const INITIAL_MATCH_BACKFILL_COUNT = 20;
const REGULAR_MATCH_SYNC_COUNT = 10;

/** How many matches (counting every game mode) each account gets in its deep history backfill. */
export const MATCH_BACKFILL_TARGET = 500;
const BACKFILL_PAGE_SIZE = 25;
/** Time budget of one backfill run; the job runs every few minutes. */
const BACKFILL_RUN_BUDGET_MS = 2 * 60 * 1_000;
/** Pacing: 2 s per Riot request (~30/min) so the backfill never uses the whole key and commands stay responsive. */
const BACKFILL_MS_PER_REQUEST = 2_000;
const MAX_BEHAVIOR_JOBS_PER_RUN = 25;
const TIMELINE_DB_BATCH_SIZE = 30;
const TIMELINE_RETRY_BASE_MS = 60_000;
const TIMELINE_RETRY_MAX_MS = 7 * 24 * 60 * 60_000;
const TIMELINE_DATA_RETRY_BASE_MS = 60_000;
const TIMELINE_DATA_RETRY_MAX_MS = 7 * 24 * 60 * 60_000;
const MATCH_DATA_RETRY_BASE_MS = 60_000;
const MATCH_DATA_RETRY_MAX_MS = 7 * 24 * 60 * 60_000;
/** Partidas que ya se volvieron a pedir en esta ejecución (por falta de puesto en Arena o de runas), para no repetirlo en cada sincronización. */
const arenaPlacementRetried = new Set<string>();
const inFlightTimelineMatches = new Set<string>();
const inFlightTimelineData = new Set<string>();
const inFlightMatchDetails = new Map<string, Promise<boolean>>();

export interface SyncSummary {
	accounts: number;
	updated: number;
	errors: number;
}

/** Refreshes all champion mastery entries for every linked account. */
export async function syncChampionMasteries(): Promise<string> {
	const accounts = await db.orm.public.RiotAccount.orderBy((account) => account.linkedAt.asc()).all();
	const summary: SyncSummary = { accounts: accounts.length, updated: 0, errors: 0 };

	for (const account of accounts) {
		if (!isRegion(account.region)) {
			logger.warn(`Skipping mastery sync for ${account.gameName}#${account.tagLine}: invalid region "${account.region}".`);
			continue;
		}

		if (account.masterySyncedAt && Date.now() - account.masterySyncedAt.getTime() < MASTERY_TTL_MS) {
			continue;
		}

		try {
			await syncAccountMastery(account, 'background');

			summary.updated++;
		} catch (error) {
			summary.errors++;
			logger.warn(`Champion mastery sync failed for ${account.gameName}#${account.tagLine}.`, error);
		}
	}

	return `${summary.updated}/${summary.accounts} accounts updated · ${summary.errors} errors`;
}

/**
 * Los PUUID de Riot se cifran por API key: si la key cambió, los guardados dan HTTP 400 y los syncs en segundo plano
 * fallarían para siempre (solo /profile y /leaderboard los reparaban). Ante ese error se resuelve el PUUID desde el
 * Riot ID guardado, se actualiza la base y se reintenta una vez con la cuenta ya corregida.
 */
async function withFreshPuuid<T>(
	account: RiotAccount,
	region: Region,
	request: (account: RiotAccount) => Promise<T>
): Promise<{ account: RiotAccount; value: T }> {
	try {
		return { account, value: await request(account) };
	} catch (error) {
		if (!(error instanceof RiotApiError) || error.kind !== 'INVALID_PUUID') throw error;

		const refreshed = await refreshStoredPuuid(account, region);
		if (refreshed.puuid === account.puuid) throw error;

		logger.info(`PUUID actualizado para ${refreshed.gameName}#${refreshed.tagLine}.`);
		return { account: refreshed, value: await request(refreshed) };
	}
}

/** Trae y guarda la maestría de campeones de UNA cuenta, sin mirar el TTL. Tira el error de Riot si falla. */
export async function syncAccountMastery(account: RiotAccount, priority: RiotRequestPriority = 'background'): Promise<void> {
	if (!isRegion(account.region)) throw new Error(`Región inválida "${account.region}" en ${account.gameName}#${account.tagLine}.`);

	const region = account.region;
	const { account: current, value: masteries } = await withFreshPuuid(account, region, (candidate) =>
		riotClient.getChampionMasteriesByPuuid(candidate.puuid, region, priority)
	);

	await persistMasteries(current.puuid, masteries);

	const updated = await db.orm.public.RiotAccount.where({ puuid: current.puuid }).updateFirst({ masterySyncedAt: new Date() });
	if (!updated) throw new Error(`Riot account ${current.puuid} was not found while saving champion mastery sync time.`);
}

export interface MatchSyncResult {
	stored: number;
	errors: number;
}

/** Stores up to 20 recent matches on first sync, then keeps the latest 10-match window fresh. */
export async function syncMatchHistory(): Promise<string> {
	const accounts = await db.orm.public.RiotAccount.orderBy((account) => account.linkedAt.asc()).all();
	const summary: SyncSummary = { accounts: accounts.length, updated: 0, errors: 0 };

	for (const account of accounts) {
		if (!isRegion(account.region)) {
			logger.warn(`Skipping match sync for ${account.gameName}#${account.tagLine}: invalid region "${account.region}".`);
			continue;
		}

		if (account.matchesSyncedAt && Date.now() - account.matchesSyncedAt.getTime() < MATCH_TTL_MS) {
			continue;
		}

		const result = await syncAccountMatches(account, account.region, 'background');
		summary.updated += result.stored;
		summary.errors += result.errors;
	}

	return `${summary.updated} new matches across ${summary.accounts} accounts · ${summary.errors} errors`;
}

const inFlightMatchSync = new Map<string, Promise<MatchSyncResult>>();

/**
 * Syncs the recent matches (every game mode) of one account.
 * Safe to call from the cron job and from commands at the same time: concurrent calls for the same account share one run.
 * Pass `count` for a quick on-demand refresh; it never marks the initial backfill as done.
 */
export function syncAccountMatches(account: RiotAccount, region: Region, priority: RiotRequestPriority, count?: number): Promise<MatchSyncResult> {
	const running = inFlightMatchSync.get(account.puuid);
	if (running) return running;

	const job = runAccountMatchSync(account, region, priority, count).finally(() => {
		inFlightMatchSync.delete(account.puuid);
	});
	inFlightMatchSync.set(account.puuid, job);
	return job;
}

type MatchOutcome = 'stored' | 'completed' | 'present' | 'missing';

/**
 * Fetches one match and stores it with all its participants.
 * - `present`: already stored (no Riot request needed).
 * - `completed`: was stored before spells/CS were saved; now filled in.
 * - `missing`: Riot lists the id but the match no longer exists (404). It is skipped, not an error.
 */
async function ingestMatch(account: RiotAccount, region: Region, matchId: string, priority: RiotRequestPriority): Promise<MatchOutcome> {
	const existing = await db.orm.public.MatchRecord
		.select('queueId', 'gameMode', 'rawMatchStatus', 'rawMatchJson')
		.include('participants', (participants) =>
			participants.where({ puuid: account.puuid }).select('summoner1Id', 'placement', 'perksJson')
		)
		.first({ matchId });

	// Las partidas de Arena guardadas sin puesto se vuelven a pedir una vez (por ejecución del bot) para completarlo:
	// los desafíos de Arena dependen de ese dato y las partidas viejas nunca se actualizaban.
	// Lo mismo con las runas, que antes no se guardaban: las partidas viejas se completan al pasar por la sincronización o el backfill.
	const missingArenaPlacement =
		existing !== null &&
		((isArenaMatch(existing.queueId, existing.gameMode) && existing.participants[0]?.placement == null) ||
			existing.participants[0]?.perksJson == null) &&
		!arenaPlacementRetried.has(matchId);

	// Matches stored before summoner spells and CS were saved are fetched once more to complete them.
	if (
		existing &&
		existing.participants[0]?.summoner1Id != null &&
		!missingArenaPlacement &&
		existing.rawMatchJson !== null &&
		existing.rawMatchStatus === 'available'
	) {
		return 'present';
	}

	if (missingArenaPlacement) {
		if (arenaPlacementRetried.size >= 2_000) arenaPlacementRetried.clear();
		arenaPlacementRetried.add(matchId);
	}

	try {
		const wasCreated = await fetchAndPersistMatch(matchId, region, priority);
		return wasCreated ? 'stored' : 'completed';
	} catch (error) {
		if (error instanceof RiotApiError && error.kind === 'NOT_FOUND') {
			return 'missing';
		}
		throw error;
	}
}

function fetchAndPersistMatch(matchId: string, region: Region, priority: RiotRequestPriority): Promise<boolean> {
	const running = inFlightMatchDetails.get(matchId);
	if (running) return running;

	const job = (async () => {
		const details = await riotClient.getMatchDetails(matchId, region, priority);
		// Riot assigns the literal PUUID "BOT" to bot participants.
		// Since every bot shares that identifier, they cannot be
		// represented individually with the current database constraint.
		const botParticipants = details.participants.filter((participant) => participant.puuid === 'BOT');
		const realParticipants = details.participants.filter((participant) => participant.puuid !== 'BOT');

		if (botParticipants.length > 0) {
			logger.debug(`Skipping ${botParticipants.length} bot participants in match ${matchId}.`);
		}

		const participantIds = realParticipants.map((participant) => participant.puuid);
		const uniqueParticipantIds = new Set(participantIds);

		if (uniqueParticipantIds.size !== participantIds.length) {
			logger.warn(`Duplicate player PUUIDs in match ${matchId}: ${participantIds.length - uniqueParticipantIds.size} duplicates.`);
		}

		const participantsByPuuid = new Map(realParticipants.map((participant) => [participant.puuid, participant]));
		return persistMatch(details, region, [...participantsByPuuid.values()]);
	})().finally(() => {
		inFlightMatchDetails.delete(matchId);
	});

	inFlightMatchDetails.set(matchId, job);
	return job;
}

async function runAccountMatchSync(
	original: RiotAccount,
	region: Region,
	priority: RiotRequestPriority,
	count: number | undefined
): Promise<MatchSyncResult> {
	let account = original;
	let stored = 0;
	let matchErrors = 0;

	try {
		const isInitialBackfill = account.matchHistoryBackfilledAt === null;

		const listing = await withFreshPuuid(account, region, (candidate) =>
			riotClient.getMatchIdsByPuuid(
				candidate.puuid,
				region,
				count ?? (isInitialBackfill ? INITIAL_MATCH_BACKFILL_COUNT : REGULAR_MATCH_SYNC_COUNT),
				priority
			)
		);
		account = listing.account;
		const matchIds = listing.value;

		for (const matchId of matchIds) {
			try {
				if ((await ingestMatch(account, region, matchId, priority)) === 'stored') {
					stored++;
				}
			} catch (error) {
				matchErrors++;
				logger.warn(`Could not persist match ${matchId} (${account.gameName}#${account.tagLine}).`, error);
			}
		}

		const updateData: {
			matchesSyncedAt?: Date;
			matchHistoryBackfilledAt?: Date;
		} = {};

		if (matchErrors === 0) {
			updateData.matchesSyncedAt = new Date();

			if (isInitialBackfill && count === undefined) {
				updateData.matchHistoryBackfilledAt = new Date();
			}
		}

		if (Object.keys(updateData).length > 0) {
			const updated = await db.orm.public.RiotAccount.where({ puuid: account.puuid }).updateFirst(updateData);
			if (!updated) throw new Error(`Riot account ${account.puuid} was not found while saving match sync progress.`);
		}
	} catch (error) {
		matchErrors++;
		logger.warn(`Match history sync failed for ${account.gameName}#${account.tagLine}.`, error);
	}

	return { stored, errors: matchErrors };
}

/* -------------------------------------------------------------------------- */
/*  Deep history backfill                                                      */
/* -------------------------------------------------------------------------- */

export interface BackfillPageResult {
	/** The account with its updated progress. */
	account: RiotAccount;
	stored: number;
	detailsFetched: number;
	errors: number;
	/** Riot requests made by this page (the match list plus every match detail). */
	requests: number;
	/** True when the account reached the target or the end of its history. */
	done: boolean;
	/** True when the page was not processed (a regular sync of the same account is running). */
	skipped: boolean;
}

/**
 * Processes ONE page of an account's deep history, starting where the previous page stopped.
 * Progress lives in `matchHistoryBackfillOffset`; `matchHistoryBackfillComplete` marks the end, either because the
 * target was reached or because Riot returned fewer ids than requested (accounts with a shorter history).
 * New games shift the history, so pages may overlap; already stored matches are skipped without a Riot request.
 */
export async function backfillAccountMatches(
	original: RiotAccount,
	region: Region,
	priority: RiotRequestPriority = 'background'
): Promise<BackfillPageResult> {
	let account = original;
	const idle = (overrides: Partial<BackfillPageResult> = {}): BackfillPageResult => ({
		account,
		stored: 0,
		detailsFetched: 0,
		errors: 0,
		requests: 0,
		done: account.matchHistoryBackfillComplete,
		skipped: false,
		...overrides
	});

	if (account.matchHistoryBackfillComplete) return idle();
	if (inFlightMatchSync.has(account.puuid)) return idle({ skipped: true });

	const offset = account.matchHistoryBackfillOffset;
	const pageSize = Math.min(BACKFILL_PAGE_SIZE, MATCH_BACKFILL_TARGET - offset);

	if (pageSize <= 0) {
		const finished = await markBackfillFinished(account, offset);
		return idle({ account: finished, done: true });
	}

	let ids: string[];
	try {
		const listing = await withFreshPuuid(account, region, (candidate) =>
			riotClient.getMatchIdsByPuuid(candidate.puuid, region, pageSize, priority, offset)
		);
		account = listing.account;
		ids = listing.value;
	} catch (error) {
		logger.warn(`Backfill: could not list matches for ${account.gameName}#${account.tagLine} (offset ${offset}).`, error);
		return idle({ errors: 1, requests: 1 });
	}

	let stored = 0;
	let detailsFetched = 0;
	let errors = 0;
	let requests = 1;

	for (const matchId of ids) {
		// Sin avanzar el offset: al volver, las partidas ya guardadas se saltean sin gastar pedidos.
		if (backfillShutdown.signal.aborted) return idle({ stored, detailsFetched, errors, requests, skipped: true });
		try {
			const outcome = await ingestMatch(account, region, matchId, priority);
			if (outcome !== 'present') requests++;
			if (outcome === 'stored') stored++;
			if (outcome === 'stored' || outcome === 'completed') detailsFetched++;
		} catch (error) {
			errors++;
			requests++;
			logger.warn(`Backfill: could not persist match ${matchId} (${account.gameName}#${account.tagLine}).`, error);
		}
	}

	// Keep the persisted offset on any failure; successful matches are already stored and are cheap to skip next time.
	if (errors > 0) {
		return idle({ stored, detailsFetched, errors, requests });
	}

	const nextOffset = offset + ids.length;
	const done = ids.length < pageSize || nextOffset >= MATCH_BACKFILL_TARGET;
	const updated = done
		? await markBackfillFinished(account, nextOffset)
		: await db.orm.public.RiotAccount.where({ puuid: account.puuid }).updateFirst({ matchHistoryBackfillOffset: nextOffset });
	if (!updated) throw new Error(`Riot account ${account.puuid} was not found while advancing its match backfill.`);

	return { account: updated, stored, detailsFetched, errors, requests, done, skipped: false };
}

async function markBackfillFinished(account: RiotAccount, offset: number): Promise<RiotAccount> {
	const updated = await db.orm.public.RiotAccount.where({ puuid: account.puuid }).updateFirst({
		matchHistoryBackfillOffset: offset,
		matchHistoryBackfillComplete: true,
		matchHistoryBackfilledAt: account.matchHistoryBackfilledAt ?? new Date()
	});
	if (!updated) throw new Error(`Riot account ${account.puuid} was not found while completing its match backfill.`);
	return updated;
}

const backfillShutdown = new AbortController();

/** Corta el backfill en curso entre partida y partida, para que el worker pueda apagarse sin que systemd lo mate. */
export function requestBackfillStop(): void {
	backfillShutdown.abort();
}

/** Espera `milliseconds`, o menos si se pidió apagar el worker. */
const sleep = (milliseconds: number) =>
	new Promise<void>((resolve) => {
		const done = () => {
			clearTimeout(timer);
			backfillShutdown.signal.removeEventListener('abort', done);
			resolve();
		};
		const timer = setTimeout(done, milliseconds);
		backfillShutdown.signal.addEventListener('abort', done, { once: true });
		if (backfillShutdown.signal.aborted) done();
	});

/**
 * Backfill job: walks the accounts that still have history to fetch, one page each in turn (least progress first, so a
 * newly linked player starts right away), until the run budget is spent. Paced to leave room for interactive requests.
 */
export async function syncMatchBackfill(options: { msPerRequest?: number; budgetMs?: number } = {}): Promise<string> {
	const msPerRequest = options.msPerRequest ?? BACKFILL_MS_PER_REQUEST;
	const deadline = Date.now() + (options.budgetMs ?? BACKFILL_RUN_BUDGET_MS);

	const pending = await db.orm.public.RiotAccount
		.where({ matchHistoryBackfillComplete: false })
		.orderBy([(account) => account.matchHistoryBackfillOffset.asc(), (account) => account.linkedAt.asc()])
		.all();
	const queue = [...pending];
	let pages = 0;
	let stored = 0;
	let errors = 0;
	let completed = 0;
	let matchDetailsFetched = 0;
	let matchDetailsUnavailable = 0;
	let matchDetailErrors = 0;
	let timelinesFetched = 0;
	let timelinesUnavailable = 0;
	let timelineErrors = 0;
	let timelineDataProcessed = 0;
	let timelineDataErrors = 0;
	let behaviorQueued = 0;
	let behaviorAnalyzed = 0;
	let behaviorErrors = 0;

	while (Date.now() < deadline && !backfillShutdown.signal.aborted) {
		const startedAt = Date.now();
		let requests = 0;
		let didWork = false;

		const account = queue.shift();
		if (account) {
			didWork = true;
			if (!isRegion(account.region)) {
				logger.warn(`Skipping backfill for ${account.gameName}#${account.tagLine}: invalid region "${account.region}".`);
			} else {
				const result = await backfillAccountMatches(account, account.region);
				if (!result.skipped) {
					pages++;
					stored += result.stored;
					matchDetailsFetched += result.detailsFetched;
					errors += result.errors;
					requests += result.requests;

					if (result.done) {
						completed++;
						logger.info(
							`Backfill complete for ${account.gameName}#${account.tagLine}: ${result.account.matchHistoryBackfillOffset} matches scanned.`
						);
					} else if (result.account.matchHistoryBackfillOffset > account.matchHistoryBackfillOffset) {
						// Only accounts that made progress go back to the end of the line.
						queue.push(result.account);
					}
				}
			}
		}

		if (Date.now() < deadline) {
			const matchDetails = await backfillOnePendingMatchDetails();
			if (matchDetails.processed) {
				didWork = true;
				requests++;
				if (matchDetails.status === 'available') matchDetailsFetched++;
				else if (matchDetails.status === 'unavailable') matchDetailsUnavailable++;
				else matchDetailErrors++;
			}
		}

		if (Date.now() < deadline) {
			const timeline = await backfillOnePendingTimeline();
			if (timeline.processed) {
				didWork = true;
				requests++;
				if (timeline.status === 'available') timelinesFetched++;
				else if (timeline.status === 'unavailable') timelinesUnavailable++;
				else timelineErrors++;
			}
		}

		if (Date.now() < deadline) {
			const timelineData = await backfillOnePendingTimelineData();
			if (timelineData.processed) {
				didWork = true;
				if (timelineData.status === 'available') timelineDataProcessed++;
				else timelineDataErrors++;
			}
		}

		if (Date.now() < deadline) {
			const behaviorQueue = await enqueueBehaviorBackfillPage();
			if (behaviorQueue.processed) {
				didWork = true;
				behaviorQueued += behaviorQueue.queued ?? 0;
			}
		}

		if (Date.now() < deadline && behaviorAnalyzed + behaviorErrors < MAX_BEHAVIOR_JOBS_PER_RUN) {
			const behavior = await processOnePlayerBehavior();
			if (behavior.processed) {
				didWork = true;
				if (behavior.status === 'available') behaviorAnalyzed++;
				else behaviorErrors++;
			}
		}

		if (!didWork) break;

		const wait = requests * msPerRequest - (Date.now() - startedAt);
		if (wait > 0 && Date.now() + wait < deadline) await sleep(wait);
	}

	return `${stored} matches stored · ${matchDetailsFetched} match payloads refreshed · ${matchDetailsUnavailable} match payloads unavailable · ${matchDetailErrors} match payload errors · ${timelinesFetched} timelines stored · ${timelineDataProcessed} timelines indexed with coordinates/events · ${timelinesUnavailable} timelines unavailable · ${behaviorQueued} player behaviors queued · ${behaviorAnalyzed} analyzed · ${behaviorErrors} retries · ${pages} pages · ${completed} accounts completed · ${queue.length} accounts pending · ${errors} match errors · ${timelineErrors} timeline errors · ${timelineDataErrors} timeline indexing errors · behavior queue: ${await summarizePlayerBehaviorBackfill()}`;
}

async function backfillOnePendingMatchDetails(): Promise<{
	processed: boolean;
	status?: 'available' | 'unavailable' | 'retry';
}> {
	const now = new Date();
	const candidates = await db.orm.public.MatchRecord
		.where((match) =>
			or(match.rawMatchStatus.eq('pending'), and(match.rawMatchStatus.eq('retry'), match.rawMatchNextAttemptAt.lte(now)))
		)
		.orderBy([(match) => match.gameStartTimestamp.asc(), (match) => match.matchId.asc()])
		.limit(20)
		.select('matchId', 'region', 'rawMatchAttempts')
		.all();
	const match = candidates.find((candidate) => !inFlightMatchDetails.has(candidate.matchId));
	if (!match) return { processed: false };

	const attempts = match.rawMatchAttempts + 1;
	const attemptUpdate = await db.orm.public.MatchRecord.where({ matchId: match.matchId }).updateFirst({
		rawMatchAttempts: attempts,
		rawMatchLastAttemptAt: now
	});
	if (!attemptUpdate) throw new Error(`Match ${match.matchId} was not found while recording a payload attempt.`);

	try {
		if (!isRegion(match.region)) throw new Error(`Invalid stored region "${match.region}".`);
		await fetchAndPersistMatch(match.matchId, match.region, 'background');
		return { processed: true, status: 'available' };
	} catch (error) {
		const unavailable = (error instanceof RiotApiError && error.kind === 'NOT_FOUND') || !isRegion(match.region);
		const detail =
			error instanceof RiotApiError
				? `${error.kind}${error.status ? ` (HTTP ${error.status})` : ''}`
				: error instanceof Error
					? error.message
					: String(error);
		const retryDelay = Math.min(MATCH_DATA_RETRY_MAX_MS, MATCH_DATA_RETRY_BASE_MS * 2 ** Math.min(attempts - 1, 12));
		const updated = await db.orm.public.MatchRecord.where({ matchId: match.matchId }).updateFirst({
			rawMatchStatus: unavailable ? 'unavailable' : 'retry',
			rawMatchNextAttemptAt: unavailable ? null : new Date(Date.now() + retryDelay),
			rawMatchLastError: detail.slice(0, 500),
			...(unavailable && {
				timelineStatus: 'unavailable',
				timelineNextAttemptAt: null,
				timelineLastError: detail.slice(0, 500)
			})
		});
		if (!updated) throw new Error(`Match ${match.matchId} was not found while saving its payload status.`);
		if (!unavailable) logger.warn(`Match payload backfill failed for ${match.matchId}; retry scheduled.`, error);
		return { processed: true, status: unavailable ? 'unavailable' : 'retry' };
	}
}

async function backfillOnePendingTimeline(): Promise<{ processed: boolean; status?: 'available' | 'unavailable' | 'retry' }> {
	const now = new Date();
	const candidates = await db.orm.public.MatchRecord
		.where({ rawMatchStatus: 'available' })
		.where((match) =>
			or(match.timelineStatus.eq('pending'), and(match.timelineStatus.eq('retry'), match.timelineNextAttemptAt.lte(now)))
		)
		.orderBy([(match) => match.gameStartTimestamp.asc(), (match) => match.matchId.asc()])
		.limit(20)
		.select('matchId', 'region', 'timelineAttempts', 'timelineJson')
		.all();
	const match = candidates.find((candidate) => !inFlightTimelineMatches.has(candidate.matchId));
	if (!match) return { processed: false };

	inFlightTimelineMatches.add(match.matchId);
	const attempts = match.timelineAttempts + 1;
	try {
		const attemptUpdate = await db.orm.public.MatchRecord.where({ matchId: match.matchId }).updateFirst({
			timelineAttempts: attempts,
			timelineLastAttemptAt: now
		});
		if (!attemptUpdate) throw new Error(`Match ${match.matchId} was not found while recording a timeline attempt.`);

		if (!isRegion(match.region)) throw new Error(`Invalid stored region "${match.region}".`);
		const timeline = await riotClient.getMatchTimeline(match.matchId, match.region, 'background');
		if (timeline.matchId !== match.matchId) throw new Error(`Timeline match ID did not match "${match.matchId}".`);

		const updated = await db.orm.public.MatchRecord.where({ matchId: match.matchId }).updateFirst({
			timelineJson: timeline.rawJson,
			timelineStatus: 'available',
			timelineNextAttemptAt: null,
			timelineFetchedAt: new Date(),
			timelineLastError: null,
			timelineDataStatus: 'pending',
			timelineDataNextAttemptAt: null
		});
		if (!updated) throw new Error(`Match ${match.matchId} was not found while saving its timeline.`);
		return { processed: true, status: 'available' };
	} catch (error) {
		const unavailable = (error instanceof RiotApiError && error.kind === 'NOT_FOUND') || !isRegion(match.region);
		const detail =
			error instanceof RiotApiError
				? `${error.kind}${error.status ? ` (HTTP ${error.status})` : ''}`
				: error instanceof Error
					? error.message
					: String(error);
		const retryDelay = Math.min(TIMELINE_RETRY_MAX_MS, TIMELINE_RETRY_BASE_MS * 2 ** Math.min(attempts - 1, 12));
		const updated = await db.orm.public.MatchRecord.where({ matchId: match.matchId }).updateFirst({
			timelineStatus: unavailable ? 'unavailable' : 'retry',
			timelineNextAttemptAt: unavailable ? null : new Date(Date.now() + retryDelay),
			timelineLastError: detail.slice(0, 500),
			...(unavailable && match.timelineJson === null
				? {
						timelineDataStatus: 'unavailable',
						timelineDataNextAttemptAt: null,
						timelineDataLastError: detail.slice(0, 500)
					}
				: {})
		});
		if (!updated) throw new Error(`Match ${match.matchId} was not found while saving its timeline status.`);
		if (!unavailable) logger.warn(`Timeline backfill failed for ${match.matchId}; retry scheduled.`, error);
		return { processed: true, status: unavailable ? 'unavailable' : 'retry' };
	} finally {
		inFlightTimelineMatches.delete(match.matchId);
	}
}

async function backfillOnePendingTimelineData(): Promise<{ processed: boolean; status?: 'available' | 'unavailable' | 'retry' }> {
	const now = new Date();
	const candidates = await db.orm.public.MatchRecord
		.where((match) => match.timelineJson.isNotNull())
		.where((match) =>
			or(
				match.timelineDataStatus.eq('pending'),
				and(match.timelineDataStatus.eq('retry'), match.timelineDataNextAttemptAt.lte(now))
			)
		)
		.orderBy([(match) => match.gameStartTimestamp.asc(), (match) => match.matchId.asc()])
		.limit(20)
		.select('matchId', 'timelineJson', 'timelineDataAttempts')
		.all();
	const match = candidates.find((candidate) => !inFlightTimelineData.has(candidate.matchId));
	if (!match || match.timelineJson === null) return { processed: false };

	inFlightTimelineData.add(match.matchId);
	const attempts = match.timelineDataAttempts + 1;
	try {
		const attemptUpdate = await db.orm.public.MatchRecord.where({ matchId: match.matchId }).updateFirst({
			timelineDataAttempts: attempts,
			timelineDataLastAttemptAt: now
		});
		if (!attemptUpdate) throw new Error(`Match ${match.matchId} was not found while recording a timeline data attempt.`);

		const { positions, events } = extractTimelineRecords(match.matchId, match.timelineJson);
		await db.transaction(async (tx) => {
			await tx.orm.public.MatchTimelinePosition.where({ matchId: match.matchId }).deleteAll();
			await tx.orm.public.MatchTimelineEvent.where({ matchId: match.matchId }).deleteAll();

			for (let offset = 0; offset < positions.length; offset += TIMELINE_DB_BATCH_SIZE) {
				const plan = tx.sql.public.MatchTimelinePosition
					.insert(positions.slice(offset, offset + TIMELINE_DB_BATCH_SIZE))
					.build();
				await tx.execute(plan);
			}
			for (let offset = 0; offset < events.length; offset += TIMELINE_DB_BATCH_SIZE) {
				const plan = tx.sql.public.MatchTimelineEvent
					.insert(events.slice(offset, offset + TIMELINE_DB_BATCH_SIZE))
					.build();
				await tx.execute(plan);
			}

			const updated = await tx.orm.public.MatchRecord.where({ matchId: match.matchId }).updateFirst({
				timelineDataStatus: 'available',
				timelineDataNextAttemptAt: null,
				timelineDataProcessedAt: new Date(),
				timelineDataLastError: null
			});
			if (!updated) throw new Error(`Match ${match.matchId} was not found while completing timeline indexing.`);
		});
		return { processed: true, status: 'available' };
	} catch (error) {
		const invalidData = error instanceof InvalidTimelineStorageError;
		const detail = error instanceof Error ? error.message : String(error);
		const retryDelay = Math.min(TIMELINE_DATA_RETRY_MAX_MS, TIMELINE_DATA_RETRY_BASE_MS * 2 ** Math.min(attempts - 1, 12));
		const updated = await db.orm.public.MatchRecord.where({ matchId: match.matchId }).updateFirst({
			timelineDataStatus: invalidData ? 'unavailable' : 'retry',
			timelineDataNextAttemptAt: invalidData ? null : new Date(Date.now() + retryDelay),
			timelineDataLastError: detail.slice(0, 500)
		});
		if (!updated) throw new Error(`Match ${match.matchId} was not found while saving its timeline indexing status.`);
		logger.warn(
			`Timeline indexing ${invalidData ? 'unavailable' : 'failed'} for ${match.matchId}${invalidData ? '.' : '; retry scheduled.'}`,
			error
		);
		return { processed: true, status: invalidData ? 'unavailable' : 'retry' };
	} finally {
		inFlightTimelineData.delete(match.matchId);
	}
}

async function persistMatch(
	details: Awaited<ReturnType<typeof riotClient.getMatchDetails>>,
	region: string,
	participants: RiotMatchParticipant[]
): Promise<boolean> {
	return db.transaction(async (tx) => {
		const existing = await tx.orm.public.MatchRecord.select('matchId').first({ matchId: details.matchId });

		const wasCreated = existing === null;

		await tx.orm.public.MatchRecord.where({ matchId: details.matchId }).upsert({
			create: {
				matchId: details.matchId,
				region,
				queueId: details.queueId,
				queueLabel: getQueueLabel(details.queueId),
				gameMode: details.gameMode,
				gameType: details.gameType ?? null,
				mapId: details.mapId ?? null,
				gameStartTimestamp: new Date(details.gameStartTimestamp),
				gameDuration: details.gameDuration,
				gameVersion: details.gameVersion ?? null,
				rawMatchJson: details.rawJson,
				rawMatchStatus: 'available',
				rawMatchNextAttemptAt: null,
				rawMatchFetchedAt: new Date(),
				rawMatchLastError: null
			},
			update: {
				region,
				queueId: details.queueId,
				queueLabel: getQueueLabel(details.queueId),
				gameMode: details.gameMode,
				gameType: details.gameType ?? null,
				mapId: details.mapId ?? null,
				gameStartTimestamp: new Date(details.gameStartTimestamp),
				gameDuration: details.gameDuration,
				gameVersion: details.gameVersion ?? null,
				rawMatchJson: details.rawJson,
				rawMatchStatus: 'available',
				rawMatchNextAttemptAt: null,
				rawMatchFetchedAt: new Date(),
				rawMatchLastError: null
			}
		});

		for (const participant of participants) {
			const data = toParticipantCreateData(participant);

			await tx.orm.public.MatchParticipant.where({ matchId: details.matchId, puuid: participant.puuid }).upsert({
				create: {
					matchId: details.matchId,
					...data
				},
				update: data,
				conflictOn: ['matchId', 'puuid']
			});
		}

		await enqueueBehaviorForMatch(tx, details.matchId);
		return wasCreated;
	});
}

async function persistMasteries(puuid: string, masteries: RiotChampionMastery[]): Promise<void> {
	const data = masteries.map((mastery) => ({
		puuid,
		championId: mastery.championId,
		championLevel: mastery.championLevel,
		championPoints: mastery.championPoints,
		lastPlayTime: mastery.lastPlayTime > 0 ? new Date(mastery.lastPlayTime) : null,
		championPointsSinceLevel: mastery.championPointsSinceLastLevel,
		championPointsUntilNextLevel: mastery.championPointsUntilNextLevel,
		tokensEarned: mastery.tokensEarned,
		chestGranted: mastery.chestGranted ?? null
	}));

	await db.transaction(async (tx) => {
		await tx.orm.public.ChampionMastery.where({ puuid }).deleteAll();

		if (data.length > 0) {
			const plan = tx.sql.public.ChampionMastery.insert(data).build();
			await tx.execute(plan);
		}
	});
}

function toParticipantCreateData(participant: RiotMatchParticipant) {
	return {
		puuid: participant.puuid,
		participantId: participant.participantId ?? null,
		summonerName: participant.summonerName ?? null,
		riotIdGameName: participant.riotIdGameName ?? null,
		riotIdTagLine: participant.riotIdTagline ?? null,
		championId: participant.championId ?? 0,
		championName: participant.championName,
		teamId: participant.teamId ?? null,
		teamPosition: participant.teamPosition ?? null,
		individualPosition: participant.individualPosition ?? null,
		win: participant.win,
		kills: participant.kills,
		deaths: participant.deaths,
		assists: participant.assists,
		champLevel: participant.champLevel ?? null,
		champExperience: participant.champExperience ?? null,
		totalDamageDealtToChampions: participant.totalDamageDealtToChampions ?? null,
		totalDamageDealt: participant.totalDamageDealt ?? null,
		damageDealtToBuildings: participant.damageDealtToBuildings ?? null,
		damageDealtToObjectives: participant.damageDealtToObjectives ?? null,
		damageDealtToTurrets: participant.damageDealtToTurrets ?? null,
		visionScore: participant.visionScore ?? null,
		damageSelfMitigated: participant.damageSelfMitigated ?? null,
		totalUnitsHealed: participant.totalUnitsHealed ?? null,
		totalDamageShieldedOnTeammates: participant.totalDamageShieldedOnTeammates ?? null,
		totalTimeCCDealt: participant.totalTimeCCDealt ?? null,
		timeCCingOthers: participant.timeCCingOthers ?? null,
		totalTimeSpentDead: participant.totalTimeSpentDead ?? null,
		longestTimeSpentLiving: participant.longestTimeSpentLiving ?? null,
		goldSpent: participant.goldSpent ?? null,
		turretTakedowns: participant.turretTakedowns ?? null,
		inhibitorTakedowns: participant.inhibitorTakedowns ?? null,
		baronTakedowns: participant.baronTakedowns ?? null,
		dragonTakedowns: participant.dragonTakedowns ?? null,
		firstBloodKill: participant.firstBloodKill ?? null,
		firstBloodAssist: participant.firstBloodAssist ?? null,
		doubleKills: participant.doubleKills ?? null,
		tripleKills: participant.tripleKills ?? null,
		quadraKills: participant.quadraKills ?? null,
		pentaKills: participant.pentaKills ?? null,
		largestKillingSpree: participant.largestKillingSpree ?? null,
		largestMultiKill: participant.largestMultiKill ?? null,
		killingSprees: participant.killingSprees ?? null,
		challengesJson: participant.challenges ? JSON.stringify(participant.challenges) : null,
		gameEndedInSurrender: participant.gameEndedInSurrender ?? null,
		teamEarlySurrendered: participant.teamEarlySurrendered ?? null,
		item0: participant.item0 ?? null,
		item1: participant.item1 ?? null,
		item2: participant.item2 ?? null,
		item3: participant.item3 ?? null,
		item4: participant.item4 ?? null,
		item5: participant.item5 ?? null,
		item6: participant.item6 ?? null,
		// En Arena es el puesto (1 a 8). Fuera de Arena Riot manda 0, que se guarda como null. Si falta `placement` se prueba con el del dúo.
		placement: participant.placement || participant.subteamPlacement || null,
		// 0 = the mode has no summoner spells (e.g. Arena); keeps the column from staying null and triggering re-fetches.
		summoner1Id: participant.summoner1Id ?? 0,
		summoner2Id: participant.summoner2Id ?? 0,
		totalMinionsKilled: participant.totalMinionsKilled ?? null,
		neutralMinionsKilled: participant.neutralMinionsKilled ?? null,
		// Runas en forma compacta ({p: árbol principal, s: secundario, k: runas, x: fragmentos}); '' si el modo no tiene runas.
		perksJson: compactPerks(participant.perks),
		goldEarned: participant.goldEarned ?? null,
		totalDamageTaken: participant.totalDamageTaken ?? null,
		totalHeal: participant.totalHeal ?? null,
		wardsPlaced: participant.wardsPlaced ?? null,
		wardsKilled: participant.wardsKilled ?? null,
		baronKills: participant.baronKills ?? null,
		dragonKills: participant.dragonKills ?? null
	};
}

/** Runas en forma compacta para guardar: árbol principal y secundario, las seis runas elegidas y los tres fragmentos. */
export function compactPerks(perks: unknown): string {
	const value = perks as
		| {
				styles?: Array<{ description?: string; style?: number; selections?: Array<{ perk?: number }> }>;
				statPerks?: { offense?: number; flex?: number; defense?: number };
		  }
		| undefined;
	if (!value || !Array.isArray(value.styles) || value.styles.length === 0) return '';

	const primary = value.styles.find((style) => style.description === 'primaryStyle') ?? value.styles[0];
	const secondary = value.styles.find((style) => style.description === 'subStyle') ?? value.styles[1];
	const ids = (style: typeof primary) =>
		(style?.selections ?? []).map((selection) => selection.perk).filter((id): id is number => Number.isInteger(id));
	const shards = [value.statPerks?.offense, value.statPerks?.flex, value.statPerks?.defense].filter((id): id is number => Number.isInteger(id));

	return JSON.stringify({ p: primary?.style ?? null, s: secondary?.style ?? null, k: [...ids(primary), ...ids(secondary)], x: shards });
}
