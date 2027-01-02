import { Queue, Worker } from 'bullmq';
import type { Job } from 'bullmq';
import { createLogger } from '../logger.js';
import { getRedisConnection } from '../redis.js';
import { withDistributedCronSlot } from './distributed-request-limiter.js';
import { closePlayerAutomationQueueProducer, enqueueScheduledPlayerAutomation } from '../player/automation-queue.js';
import { telemetry } from '../telemetry.js';
import { requestBackfillStop, syncChampionMasteries, syncMatchBackfill, syncMatchHistory } from './data-sync.js';
import { RIOT_DATA_QUEUE_NAME, RIOT_DATA_SCHEDULES, type RiotDataJobData, type RiotDataJobName, type RiotDataQueue } from './data-sync-queue.js';

const logger = createLogger('riot.data-worker');

async function runJob(job: Job<RiotDataJobData, string, RiotDataJobName>): Promise<string> {
	switch (job.name) {
		case 'riot-champion-mastery-sync':
			return syncChampionMasteries();
		case 'riot-match-history-sync':
			return syncMatchHistory();
		case 'riot-match-backfill':
			return syncMatchBackfill();
		case 'player-automation':
			return enqueueScheduledPlayerAutomation();
		case 'telemetry-batch-summary':
			telemetry.emitBatchSummaries();
			return 'Telemetry batch summaries emitted';
		default: {
			const unreachable: never = job.name;
			throw new Error(`Unknown Riot data job "${unreachable}".`);
		}
	}
}

function processJob(job: Job<RiotDataJobData, string, RiotDataJobName>): Promise<string> {
	return withDistributedCronSlot(() => runJob(job));
}

async function closeResources(worker: Worker<RiotDataJobData, string, RiotDataJobName>, queue: RiotDataQueue): Promise<void> {
	requestBackfillStop();
	const workerResult = await Promise.allSettled([worker.close()]);
	const queueResults = await Promise.allSettled([queue.close(), closePlayerAutomationQueueProducer()]);
	const failures = [
		...workerResult.flatMap((result) => (result.status === 'rejected' ? [result.reason] : [])),
		...queueResults.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []))
	];
	if (failures.length) throw new AggregateError(failures, 'Failed to close Riot data worker resources.');
}

export async function startRiotDataWorker(): Promise<() => Promise<void>> {
	const connection = getRedisConnection();
	const queue = new Queue<RiotDataJobData, string, RiotDataJobName>(RIOT_DATA_QUEUE_NAME, { connection });

	try {
		await queue.setGlobalConcurrency(1);
		for (const schedule of RIOT_DATA_SCHEDULES) {
			await queue.upsertJobScheduler(
				schedule.name,
				{ pattern: schedule.pattern, ...(schedule.immediately ? { immediately: true } : {}) },
				{
					name: schedule.name,
					data: {},
					opts: {
						priority: schedule.priority,
						attempts: 3,
						backoff: { type: 'exponential', delay: 5_000 },
						removeOnComplete: { age: 3 * 24 * 60 * 60, count: 1_000 },
						removeOnFail: { age: 30 * 24 * 60 * 60, count: 5_000 }
					}
				}
			);
		}

		const worker = new Worker<RiotDataJobData, string, RiotDataJobName>(RIOT_DATA_QUEUE_NAME, processJob, {
			connection,
			concurrency: 1,
			name: 'capygg-riot-data-worker'
		});
		worker.on('completed', (job, result) => logger.info(`${job.name} completed: ${result}`));
		worker.on('failed', (job, error) => logger.error(`${job?.name ?? 'Riot data job'} failed.`, error));
		worker.on('error', (error) => logger.error('Riot data queue worker error.', error));

		logger.info('Durable Riot data schedules registered; global worker concurrency is 1.');
		return () => closeResources(worker, queue);
	} catch (error) {
		await queue.close().catch((closeError: unknown) => {
			throw new AggregateError([error, closeError], 'Riot data worker startup and cleanup both failed.');
		});
		throw error;
	}
}
