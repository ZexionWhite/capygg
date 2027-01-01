import { Queue } from 'bullmq';
import type { JobsOptions } from 'bullmq';
import { getRedisConnection } from '../redis.js';

export const RIOT_DATA_QUEUE_NAME = 'capygg-riot-data';

export type RiotDataJobName =
	| 'riot-champion-mastery-sync'
	| 'riot-match-history-sync'
	| 'riot-match-backfill'
	| 'player-automation'
	| 'telemetry-batch-summary';

export type RiotDataJobData = Record<string, never>;
export type RiotDataQueue = Queue<RiotDataJobData, string, RiotDataJobName>;

export const RIOT_DATA_SCHEDULES: Array<{
	name: RiotDataJobName;
	pattern: string;
	priority: number;
	immediately?: boolean;
}> = [
	{ name: 'riot-champion-mastery-sync', pattern: '0 0 */6 * * *', priority: 2, immediately: true },
	{ name: 'riot-match-history-sync', pattern: '0 */10 * * * *', priority: 1, immediately: true },
	{ name: 'riot-match-backfill', pattern: '0 */3 * * * *', priority: 3, immediately: true },
	{ name: 'player-automation', pattern: '0 */15 * * * *', priority: 4, immediately: true },
	{ name: 'telemetry-batch-summary', pattern: '*/30 * * * * *', priority: 5 }
];

const retentionOptions = {
	attempts: 3,
	backoff: { type: 'exponential' as const, delay: 5_000 },
	removeOnComplete: { age: 3 * 24 * 60 * 60, count: 1_000 },
	removeOnFail: { age: 30 * 24 * 60 * 60, count: 5_000 }
};

let producer: RiotDataQueue | undefined;

function getProducer(): RiotDataQueue {
	producer ??= new Queue<RiotDataJobData, string, RiotDataJobName>(RIOT_DATA_QUEUE_NAME, {
		connection: getRedisConnection()
	});
	return producer;
}

export async function enqueueRiotDataJob(name: RiotDataJobName): Promise<string> {
	const schedule = RIOT_DATA_SCHEDULES.find((candidate) => candidate.name === name);
	if (!schedule) throw new Error(`Unknown Riot data job "${name}".`);
	const options: JobsOptions = { ...retentionOptions, priority: schedule.priority };
	const job = await getProducer().add(name, {}, options);
	return `Queued ${name} (job ${job.id ?? 'unknown'}).`;
}

export async function closeRiotDataQueueProducer(): Promise<void> {
	if (!producer) return;
	const current = producer;
	producer = undefined;
	await current.close();
}
