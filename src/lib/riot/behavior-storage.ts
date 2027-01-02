import { and, or } from '@prisma/orm-postgres/orm-client';
import { db } from '../../prisma/db.js';
import { createLogger } from '../logger.js';
import {
	BEHAVIOR_ANALYSIS_VERSION,
	BEHAVIOR_PROFILE_WINDOWS,
	analyzePlayerMatchBehavior,
	normalizeBehaviorRole,
	parseBehaviorMetricsJson,
	summarizeBehaviorProfile,
	type BehaviorEvent,
	type BehaviorPosition,
	type BehaviorSample
} from './behavior-analysis.js';

const logger = createLogger('riot.behavior');
const BEHAVIOR_BACKFILL_PAGE_SIZE = 25;
const BEHAVIOR_RETRY_BASE_MS = 60_000;
const BEHAVIOR_RETRY_MAX_MS = 7 * 24 * 60 * 60_000;
const BEHAVIOR_PROCESSING_STALE_MS = 15 * 60_000;
const inFlightBehaviorAccounts = new Set<string>();
const inFlightBehaviorJobs = new Set<number>();

type BehaviorTransaction = Parameters<Parameters<typeof db.transaction>[0]>[0];

export interface BehaviorQueueResult {
	processed: boolean;
	queued?: number;
	status?: 'available' | 'unavailable' | 'retry';
}

function retryDelay(attempts: number): number {
	return Math.min(BEHAVIOR_RETRY_MAX_MS, BEHAVIOR_RETRY_BASE_MS * 2 ** Math.min(attempts - 1, 12));
}

async function enqueueParticipants(
	tx: BehaviorTransaction,
	participants: Array<{
		matchId: string;
		puuid: string;
		championId: number;
		championName: string;
		teamPosition: string | null;
		individualPosition: string | null;
		match: { queueId: number; gameStartTimestamp: Date } | null;
	}>
): Promise<void> {
	for (const participant of participants) {
		if (!participant.match) throw new Error(`Stored match ${participant.matchId} is missing for participant ${participant.puuid}.`);
		await tx.orm.public.PlayerMatchBehavior.where({ matchId: participant.matchId, puuid: participant.puuid }).upsert({
			create: {
				matchId: participant.matchId,
				puuid: participant.puuid,
				queueId: participant.match.queueId,
				role: normalizeBehaviorRole(participant.teamPosition) ?? normalizeBehaviorRole(participant.individualPosition),
				championId: participant.championId,
				championName: participant.championName,
				gameStartTimestamp: participant.match.gameStartTimestamp
			},
			update: {},
			conflictOn: ['matchId', 'puuid']
		});
	}
}

/** Enqueues only participants whose PUUID belongs to a currently linked Riot account. */
export async function enqueueBehaviorForMatch(tx: BehaviorTransaction, matchId: string): Promise<number> {
	const linkedAccounts = await tx.orm.public.RiotAccount.select('puuid').all();
	if (linkedAccounts.length === 0) return 0;
	const participants = await tx.orm.public.MatchParticipant
		.where((participant) => and(participant.matchId.eq(matchId), participant.puuid.in(linkedAccounts.map(({ puuid }) => puuid))))
		.select('matchId', 'puuid', 'championId', 'championName', 'teamPosition', 'individualPosition')
		.include('match', (match) => match.select('queueId', 'gameStartTimestamp'))
		.all();
	await enqueueParticipants(tx, participants);
	return participants.length;
}

/** Adds one stable page of already-stored matches for a linked account to the shared background work queue. */
export async function enqueueBehaviorBackfillPage(): Promise<BehaviorQueueResult> {
	const account = await db.orm.public.RiotAccount
		.where({ behaviorBackfillComplete: false })
		.orderBy([(account) => account.behaviorBackfillOffset.asc(), (account) => account.linkedAt.asc()])
		.select('puuid', 'behaviorBackfillOffset')
		.first();
	if (!account || inFlightBehaviorAccounts.has(account.puuid)) return { processed: false };

	inFlightBehaviorAccounts.add(account.puuid);
	try {
		const participants = await db.orm.public.MatchParticipant
			.where({ puuid: account.puuid })
			.where((participant) => participant.match.some((match) => match.rawMatchStatus.eq('available')))
			.orderBy((participant) => participant.id.asc())
			.offset(account.behaviorBackfillOffset)
			.limit(BEHAVIOR_BACKFILL_PAGE_SIZE)
			.select('matchId', 'puuid', 'championId', 'championName', 'teamPosition', 'individualPosition')
			.include('match', (match) => match.select('queueId', 'gameStartTimestamp'))
			.all();

		await db.transaction((tx) => enqueueParticipants(tx, participants));

		const updated = await db.orm.public.RiotAccount.where({ puuid: account.puuid }).updateFirst({
			behaviorBackfillOffset: account.behaviorBackfillOffset + participants.length,
			...(participants.length < BEHAVIOR_BACKFILL_PAGE_SIZE ? { behaviorBackfillComplete: true } : {})
		});
		if (!updated) throw new Error(`Riot account ${account.puuid} was not found while advancing its behavior backfill.`);
		return { processed: true, queued: participants.length };
	} finally {
		inFlightBehaviorAccounts.delete(account.puuid);
	}
}

async function persistProfileSnapshots(
	tx: BehaviorTransaction,
	job: {
		puuid: string;
		matchId: string;
		queueId: number;
		role: string | null;
		championId: number;
		gameStartTimestamp: Date;
	}
): Promise<void> {
	const scopes: Array<{
		profileKey: string;
		queueId: number | null;
		role: string | null;
		championId: number | null;
		where: { queueId?: number; role?: string; championId?: number };
	}> = [
		{ profileKey: 'all', queueId: null, role: null, championId: null, where: {} },
		{ profileKey: `queue:${job.queueId}`, queueId: job.queueId, role: null, championId: null, where: { queueId: job.queueId } },
		...(job.role
			? [
					{
						profileKey: `role:${job.queueId}:${job.role}`,
						queueId: job.queueId,
						role: job.role,
						championId: null,
						where: { queueId: job.queueId, role: job.role }
					}
				]
			: []),
		{
			profileKey: `champion:${job.queueId}:${job.championId}`,
			queueId: job.queueId,
			role: null,
			championId: job.championId,
			where: { queueId: job.queueId, championId: job.championId }
		},
		...(job.role
			? [
					{
						profileKey: `role_champion:${job.queueId}:${job.role}:${job.championId}`,
						queueId: job.queueId,
						role: job.role,
						championId: job.championId,
						where: { queueId: job.queueId, role: job.role, championId: job.championId }
					}
				]
			: [])
	];

	for (const scope of scopes) {
		const rows = await tx.orm.public.PlayerMatchBehavior
			.where({ puuid: job.puuid, status: 'available', algorithmVersion: BEHAVIOR_ANALYSIS_VERSION })
			.where((behavior) => behavior.gameStartTimestamp.lte(job.gameStartTimestamp))
			.with((query) => scope.where.queueId !== undefined && query.where({ queueId: scope.where.queueId }))
			.with((query) => scope.where.role !== undefined && query.where({ role: scope.where.role }))
			.with((query) => scope.where.championId !== undefined && query.where({ championId: scope.where.championId }))
			.orderBy([(behavior) => behavior.gameStartTimestamp.desc(), (behavior) => behavior.matchId.desc()])
			.limit(Math.max(...BEHAVIOR_PROFILE_WINDOWS))
			.select('matchId', 'gameStartTimestamp', 'championId', 'championName', 'metricsJson')
			.all();
		const samples: BehaviorSample[] = [];
		for (const row of rows) {
			if (row.metricsJson === null) {
				logger.warn(`Behavior metrics are missing for ${row.matchId}; excluding it from the profile sample.`);
				continue;
			}
			try {
				samples.push({
					matchId: row.matchId,
					gameStartTimestamp: row.gameStartTimestamp,
					championId: row.championId,
					championName: row.championName,
					metrics: parseBehaviorMetricsJson(row.metricsJson)
				});
			} catch (error) {
				logger.warn(`Stored behavior metrics are invalid for ${row.matchId}; excluding it from the profile sample.`, error);
			}
		}

		for (const windowSize of BEHAVIOR_PROFILE_WINDOWS) {
			if (samples.length === 0) continue;
			const summary = summarizeBehaviorProfile(samples, windowSize, scope.profileKey);
			await tx.orm.public.PlayerBehaviorSnapshot
				.where({
					puuid: job.puuid,
					profileKey: scope.profileKey,
					windowSize,
					asOfMatchId: job.matchId,
					algorithmVersion: BEHAVIOR_ANALYSIS_VERSION
				})
				.upsert({
					create: {
						puuid: job.puuid,
						profileKey: scope.profileKey,
						queueId: scope.queueId,
						role: scope.role,
						championId: scope.championId,
						windowSize,
						sampleSize: summary.sampleSize,
						asOfMatchId: job.matchId,
						asOfTimestamp: job.gameStartTimestamp,
						algorithmVersion: BEHAVIOR_ANALYSIS_VERSION,
						metricsJson: JSON.stringify(summary.metrics),
						patternsJson: JSON.stringify(summary.patterns),
						trendJson: JSON.stringify(summary.trends)
					},
					update: {
						sampleSize: summary.sampleSize,
						asOfTimestamp: job.gameStartTimestamp,
						metricsJson: JSON.stringify(summary.metrics),
						patternsJson: JSON.stringify(summary.patterns),
						trendJson: JSON.stringify(summary.trends)
					},
					conflictOn: ['puuid', 'profileKey', 'windowSize', 'asOfMatchId', 'algorithmVersion']
				});
		}
	}
}

/** Processes one ready, persisted player-match behavior job without consuming a Riot API request. */
export async function processOnePlayerBehavior(): Promise<BehaviorQueueResult> {
	const now = new Date();
	const staleBefore = new Date(now.getTime() - BEHAVIOR_PROCESSING_STALE_MS);
	const candidates = await db.orm.public.PlayerMatchBehavior
		.where((job) =>
			or(
				job.status.eq('pending'),
				and(job.status.eq('retry'), job.nextAttemptAt.lte(now)),
				and(
					job.status.eq('processing'),
					or(job.processingStartedAt.isNull(), job.processingStartedAt.lte(staleBefore))
				),
				and(job.status.eq('available'), job.algorithmVersion.lt(BEHAVIOR_ANALYSIS_VERSION))
			)
		)
		.where((job) =>
			job.match.some((match) =>
				or(
					match.timelineDataStatus.in(['available', 'unavailable']),
					and(match.timelineStatus.eq('unavailable'), match.timelineJson.isNull())
				)
			)
		)
		.orderBy([(job) => job.match.gameStartTimestamp.asc(), (job) => job.createdAt.asc()])
		.limit(30)
		.select('id', 'puuid', 'matchId', 'queueId', 'role', 'championId', 'championName', 'gameStartTimestamp', 'status', 'attempts')
		.all();
	const candidate = candidates.find((job) => !inFlightBehaviorJobs.has(job.id));
	if (!candidate) return { processed: false };

	const claim = await db.orm.public.PlayerMatchBehavior
		.where({ id: candidate.id, status: candidate.status })
		.with((query) => candidate.status === 'retry' && query.where((job) => job.nextAttemptAt.lte(now)))
		.with((query) => candidate.status === 'available' && query.where((job) => job.algorithmVersion.lt(BEHAVIOR_ANALYSIS_VERSION)))
		.with(
			(query) =>
				candidate.status === 'processing' &&
				query.where((job) => or(job.processingStartedAt.isNull(), job.processingStartedAt.lte(staleBefore)))
		)
		.updateAndCount((job, { fns }) => ({
			status: 'processing',
			processingStartedAt: now,
			attempts: fns.raw`${job.attempts} + 1`.returns('pg/int4@1'),
			nextAttemptAt: null,
			lastError: null
		}));
	if (claim !== 1) return { processed: false };

	inFlightBehaviorJobs.add(candidate.id);
	const attempts = candidate.attempts + 1;
	try {
		const row = await db.orm.public.PlayerMatchBehavior
			.include('match', (match) =>
				match.include('participants').include('timelinePositions').include('timelineEvents')
			)
			.first({ id: candidate.id });
		if (!row) return { processed: false };
		if (!row.match) throw new Error(`Stored match ${row.matchId} is missing for behavior job ${row.id}.`);
		const match = row.match;
		const player = match.participants.find((participant) => participant.puuid === row.puuid);
		if (!player) throw new Error(`Stored match participant ${row.puuid} is missing from ${row.matchId}.`);

		const timelineAvailable = match.timelineDataStatus === 'available';
		const positions: BehaviorPosition[] = timelineAvailable
			? match.timelinePositions.map((position) => ({
					participantId: position.participantId,
					timestamp: position.timestamp,
					x: position.x,
					y: position.y,
					totalGold: position.totalGold,
					xp: position.xp,
					minionsKilled: position.minionsKilled,
					jungleMinionsKilled: position.jungleMinionsKilled
				}))
			: [];
		const events: BehaviorEvent[] = timelineAvailable
			? match.timelineEvents.map((event) => ({
					timestamp: event.timestamp,
					type: event.type,
					teamId: event.teamId,
					killerId: event.killerId,
					victimId: event.victimId,
					assistingParticipantIdsJson: event.assistingParticipantIdsJson,
					shutdownBounty: event.shutdownBounty,
					monsterType: event.monsterType,
					monsterSubType: event.monsterSubType,
					buildingType: event.buildingType,
					x: event.x,
					y: event.y
				}))
			: [];
		const participants = match.participants.map((participant) => ({
			participantId: participant.participantId,
			puuid: participant.puuid,
			teamId: participant.teamId,
			championId: participant.championId,
			championName: participant.championName,
			teamPosition: participant.teamPosition,
			individualPosition: participant.individualPosition,
			win: participant.win,
			kills: participant.kills,
			deaths: participant.deaths,
			assists: participant.assists,
			totalMinionsKilled: participant.totalMinionsKilled,
			neutralMinionsKilled: participant.neutralMinionsKilled,
			goldEarned: participant.goldEarned,
			champExperience: participant.champExperience,
			totalDamageDealtToChampions: participant.totalDamageDealtToChampions,
			damageDealtToObjectives: participant.damageDealtToObjectives,
			damageDealtToTurrets: participant.damageDealtToTurrets,
			totalDamageTaken: participant.totalDamageTaken,
			damageSelfMitigated: participant.damageSelfMitigated,
			totalHeal: participant.totalHeal,
			totalDamageShieldedOnTeammates: participant.totalDamageShieldedOnTeammates,
			timeCCingOthers: participant.timeCCingOthers,
			visionScore: participant.visionScore,
			wardsPlaced: participant.wardsPlaced,
			wardsKilled: participant.wardsKilled
		}));
		const result = analyzePlayerMatchBehavior({
			mapId: match.mapId,
			queueId: match.queueId,
			durationSeconds: match.gameDuration,
			playerPuuid: row.puuid,
			participants,
			positions,
			events,
			timelineAvailable
		});

		await db.transaction(async (tx) => {
			const updated = await tx.orm.public.PlayerMatchBehavior.where({ id: row.id }).updateFirst({
				queueId: match.queueId,
				role: normalizeBehaviorRole(player.teamPosition) ?? normalizeBehaviorRole(player.individualPosition),
				championId: player.championId,
				championName: player.championName,
				gameStartTimestamp: match.gameStartTimestamp,
				status: 'available',
				processingStartedAt: null,
				nextAttemptAt: null,
				lastError: null,
				algorithmVersion: BEHAVIOR_ANALYSIS_VERSION,
				metricsJson: JSON.stringify(result.metrics),
				patternsJson: JSON.stringify(result.patterns),
				qualityJson: JSON.stringify(result.quality),
				calculatedAt: new Date()
			});
			if (!updated) throw new Error(`Player behavior job ${row.id} was not found while saving its analysis.`);
			await persistProfileSnapshots(tx, {
				puuid: row.puuid,
				matchId: row.matchId,
				queueId: match.queueId,
				role: normalizeBehaviorRole(player.teamPosition) ?? normalizeBehaviorRole(player.individualPosition),
				championId: player.championId,
				gameStartTimestamp: match.gameStartTimestamp
			});
		});
		return { processed: true, status: 'available' };
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		const delay = retryDelay(attempts);
		const updated = await db.orm.public.PlayerMatchBehavior.where({ id: candidate.id }).updateFirst({
			status: 'retry',
			processingStartedAt: null,
			nextAttemptAt: new Date(Date.now() + delay),
			lastError: detail.slice(0, 500)
		});
		if (!updated) throw new Error(`Player behavior job ${candidate.id} was not found while scheduling its retry.`);
		logger.warn(`Behavior analysis failed for ${candidate.matchId}; retry scheduled.`, error);
		return { processed: true, status: 'retry' };
	} finally {
		inFlightBehaviorJobs.delete(candidate.id);
	}
}

export async function summarizePlayerBehaviorBackfill(): Promise<string> {
	const [pending, retry, available, unavailable, queuedAccounts] = await Promise.all([
		db.orm.public.PlayerMatchBehavior.where({ status: 'pending' }).aggregate((aggregate) => ({ count: aggregate.count() })),
		db.orm.public.PlayerMatchBehavior.where({ status: 'retry' }).aggregate((aggregate) => ({ count: aggregate.count() })),
		db.orm.public.PlayerMatchBehavior.where({ status: 'available' }).aggregate((aggregate) => ({ count: aggregate.count() })),
		db.orm.public.PlayerMatchBehavior.where({ status: 'unavailable' }).aggregate((aggregate) => ({ count: aggregate.count() })),
		db.orm.public.RiotAccount.where({ behaviorBackfillComplete: false }).aggregate((aggregate) => ({ count: aggregate.count() }))
	]);
	return `${available.count} analyzed · ${pending.count} pending · ${retry.count} retrying · ${unavailable.count} unavailable · ${queuedAccounts.count} linked-account backfills pending`;
}
