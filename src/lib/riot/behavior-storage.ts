import { container } from '@sapphire/framework';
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

type BehaviorTransaction = Parameters<Parameters<typeof container.prisma.$transaction>[0]>[0];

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
		match: { queueId: number; gameStartTimestamp: Date };
	}>
): Promise<void> {
	for (const participant of participants) {
		await tx.playerMatchBehavior.upsert({
			where: { matchId_puuid: { matchId: participant.matchId, puuid: participant.puuid } },
			create: {
				matchId: participant.matchId,
				puuid: participant.puuid,
				queueId: participant.match.queueId,
				role: normalizeBehaviorRole(participant.teamPosition) ?? normalizeBehaviorRole(participant.individualPosition),
				championId: participant.championId,
				championName: participant.championName,
				gameStartTimestamp: participant.match.gameStartTimestamp
			},
			update: {}
		});
	}
}

/** Enqueues only participants whose PUUID belongs to a currently linked Riot account. */
export async function enqueueBehaviorForMatch(tx: BehaviorTransaction, matchId: string): Promise<number> {
	const linkedAccounts = await tx.riotAccount.findMany({ select: { puuid: true } });
	if (linkedAccounts.length === 0) return 0;
	const participants = await tx.matchParticipant.findMany({
		where: { matchId, puuid: { in: linkedAccounts.map(({ puuid }) => puuid) } },
		select: {
			matchId: true,
			puuid: true,
			championId: true,
			championName: true,
			teamPosition: true,
			individualPosition: true,
			match: { select: { queueId: true, gameStartTimestamp: true } }
		}
	});
	await enqueueParticipants(tx, participants);
	return participants.length;
}

/** Adds one stable page of already-stored matches for a linked account to the shared background work queue. */
export async function enqueueBehaviorBackfillPage(): Promise<BehaviorQueueResult> {
	const account = await container.prisma.riotAccount.findFirst({
		where: { behaviorBackfillComplete: false },
		orderBy: [{ behaviorBackfillOffset: 'asc' }, { linkedAt: 'asc' }],
		select: { puuid: true, behaviorBackfillOffset: true }
	});
	if (!account || inFlightBehaviorAccounts.has(account.puuid)) return { processed: false };

	inFlightBehaviorAccounts.add(account.puuid);
	try {
		const participants = await container.prisma.matchParticipant.findMany({
			where: {
				puuid: account.puuid,
				match: { rawMatchStatus: 'available' }
			},
			orderBy: { id: 'asc' },
			skip: account.behaviorBackfillOffset,
			take: BEHAVIOR_BACKFILL_PAGE_SIZE,
			select: {
				matchId: true,
				puuid: true,
				championId: true,
				championName: true,
				teamPosition: true,
				individualPosition: true,
				match: { select: { queueId: true, gameStartTimestamp: true } }
			}
		});

		await container.prisma.$transaction((tx) => enqueueParticipants(tx, participants));

		await container.prisma.riotAccount.update({
			where: { puuid: account.puuid },
			data: {
				behaviorBackfillOffset: account.behaviorBackfillOffset + participants.length,
				...(participants.length < BEHAVIOR_BACKFILL_PAGE_SIZE ? { behaviorBackfillComplete: true } : {})
			}
		});
		return { processed: true, queued: participants.length };
	} finally {
		inFlightBehaviorAccounts.delete(account.puuid);
	}
}

function readyMatchFilter() {
	return {
		is: {
			OR: [{ timelineDataStatus: { in: ['available', 'unavailable'] } }, { timelineStatus: 'unavailable', timelineJson: null }]
		}
	};
}

function claimFilter(status: string, id: number, now: Date, staleBefore: Date, algorithmVersion: number) {
	if (status === 'pending') return { id, status: 'pending' };
	if (status === 'retry') return { id, status: 'retry', nextAttemptAt: { lte: now } };
	if (status === 'available') return { id, status: 'available', algorithmVersion: { lt: algorithmVersion } };
	return {
		id,
		status: 'processing',
		OR: [{ processingStartedAt: null }, { processingStartedAt: { lte: staleBefore } }]
	};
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
		const rows = await tx.playerMatchBehavior.findMany({
			where: {
				puuid: job.puuid,
				status: 'available',
				algorithmVersion: BEHAVIOR_ANALYSIS_VERSION,
				gameStartTimestamp: { lte: job.gameStartTimestamp },
				...scope.where
			},
			orderBy: [{ gameStartTimestamp: 'desc' }, { matchId: 'desc' }],
			take: Math.max(...BEHAVIOR_PROFILE_WINDOWS),
			select: { matchId: true, gameStartTimestamp: true, championId: true, championName: true, metricsJson: true }
		});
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
			const unique = {
				puuid_profileKey_windowSize_asOfMatchId_algorithmVersion: {
					puuid: job.puuid,
					profileKey: scope.profileKey,
					windowSize,
					asOfMatchId: job.matchId,
					algorithmVersion: BEHAVIOR_ANALYSIS_VERSION
				}
			};
			await tx.playerBehaviorSnapshot.upsert({
				where: unique,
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
				}
			});
		}
	}
}

/** Processes one ready, persisted player-match behavior job without consuming a Riot API request. */
export async function processOnePlayerBehavior(): Promise<BehaviorQueueResult> {
	const now = new Date();
	const staleBefore = new Date(now.getTime() - BEHAVIOR_PROCESSING_STALE_MS);
	const candidates = await container.prisma.playerMatchBehavior.findMany({
		where: {
			OR: [
				{ status: 'pending' },
				{ status: 'retry', nextAttemptAt: { lte: now } },
				{ status: 'processing', OR: [{ processingStartedAt: null }, { processingStartedAt: { lte: staleBefore } }] },
				{ status: 'available', algorithmVersion: { lt: BEHAVIOR_ANALYSIS_VERSION } }
			],
			match: readyMatchFilter()
		},
		orderBy: [{ match: { gameStartTimestamp: 'asc' } }, { createdAt: 'asc' }],
		take: 30,
		select: {
			id: true,
			puuid: true,
			matchId: true,
			queueId: true,
			role: true,
			championId: true,
			championName: true,
			gameStartTimestamp: true,
			status: true,
			attempts: true
		}
	});
	const candidate = candidates.find((job) => !inFlightBehaviorJobs.has(job.id));
	if (!candidate) return { processed: false };

	const claim = await container.prisma.playerMatchBehavior.updateMany({
		where: claimFilter(candidate.status, candidate.id, now, staleBefore, BEHAVIOR_ANALYSIS_VERSION),
		data: {
			status: 'processing',
			processingStartedAt: now,
			attempts: { increment: 1 },
			nextAttemptAt: null,
			lastError: null
		}
	});
	if (claim.count !== 1) return { processed: false };

	inFlightBehaviorJobs.add(candidate.id);
	const attempts = candidate.attempts + 1;
	try {
		const row = await container.prisma.playerMatchBehavior.findUnique({
			where: { id: candidate.id },
			include: {
				match: {
					include: { participants: true, timelinePositions: true, timelineEvents: true }
				}
			}
		});
		if (!row) return { processed: false };
		const player = row.match.participants.find((participant) => participant.puuid === row.puuid);
		if (!player) throw new Error(`Stored match participant ${row.puuid} is missing from ${row.matchId}.`);

		const timelineAvailable = row.match.timelineDataStatus === 'available';
		const positions: BehaviorPosition[] = timelineAvailable
			? row.match.timelinePositions.map((position) => ({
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
			? row.match.timelineEvents.map((event) => ({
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
		const participants = row.match.participants.map((participant) => ({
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
			mapId: row.match.mapId,
			queueId: row.match.queueId,
			durationSeconds: row.match.gameDuration,
			playerPuuid: row.puuid,
			participants,
			positions,
			events,
			timelineAvailable
		});

		await container.prisma.$transaction(async (tx) => {
			await tx.playerMatchBehavior.update({
				where: { id: row.id },
				data: {
					queueId: row.match.queueId,
					role: normalizeBehaviorRole(player.teamPosition) ?? normalizeBehaviorRole(player.individualPosition),
					championId: player.championId,
					championName: player.championName,
					gameStartTimestamp: row.match.gameStartTimestamp,
					status: 'available',
					processingStartedAt: null,
					nextAttemptAt: null,
					lastError: null,
					algorithmVersion: BEHAVIOR_ANALYSIS_VERSION,
					metricsJson: JSON.stringify(result.metrics),
					patternsJson: JSON.stringify(result.patterns),
					qualityJson: JSON.stringify(result.quality),
					calculatedAt: new Date()
				}
			});
			await persistProfileSnapshots(tx, {
				puuid: row.puuid,
				matchId: row.matchId,
				queueId: row.match.queueId,
				role: normalizeBehaviorRole(player.teamPosition) ?? normalizeBehaviorRole(player.individualPosition),
				championId: player.championId,
				gameStartTimestamp: row.match.gameStartTimestamp
			});
		});
		return { processed: true, status: 'available' };
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		const delay = retryDelay(attempts);
		await container.prisma.playerMatchBehavior.update({
			where: { id: candidate.id },
			data: {
				status: 'retry',
				processingStartedAt: null,
				nextAttemptAt: new Date(Date.now() + delay),
				lastError: detail.slice(0, 500)
			}
		});
		logger.warn(`Behavior analysis failed for ${candidate.matchId}; retry scheduled.`, error);
		return { processed: true, status: 'retry' };
	} finally {
		inFlightBehaviorJobs.delete(candidate.id);
	}
}

export async function summarizePlayerBehaviorBackfill(): Promise<string> {
	const [pending, retry, available, unavailable, queuedAccounts] = await Promise.all([
		container.prisma.playerMatchBehavior.count({ where: { status: 'pending' } }),
		container.prisma.playerMatchBehavior.count({ where: { status: 'retry' } }),
		container.prisma.playerMatchBehavior.count({ where: { status: 'available' } }),
		container.prisma.playerMatchBehavior.count({ where: { status: 'unavailable' } }),
		container.prisma.riotAccount.count({ where: { behaviorBackfillComplete: false } })
	]);
	return `${available} analyzed · ${pending} pending · ${retry} retrying · ${unavailable} unavailable · ${queuedAccounts} linked-account backfills pending`;
}
