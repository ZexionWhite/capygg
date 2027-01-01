import { container } from '@sapphire/framework';
import { Queue, Worker } from 'bullmq';
import type { Job } from 'bullmq';
import { createLogger } from '../logger.js';
import { getRedisConnection } from '../redis.js';
import { syncSeason } from '../seasons/finalize.js';
import { refreshPlayerAutomation } from './automation.js';

const QUEUE_NAME = 'capygg-player-automation';
const JOB_NAME = 'refresh-player-account';
const logger = createLogger('player-automation.worker');

interface PlayerAutomationJobData {
	puuid: string;
}

type PlayerAutomationWorker = Worker<PlayerAutomationJobData, string, typeof JOB_NAME>;
type PlayerAutomationQueue = Queue<PlayerAutomationJobData, string, typeof JOB_NAME>;

let producer: PlayerAutomationQueue | undefined;
let worker: PlayerAutomationWorker | undefined;
let workerQueue: PlayerAutomationQueue | undefined;
let workerStartPromise: Promise<void> | undefined;

function getProducer(): PlayerAutomationQueue {
	producer ??= new Queue<PlayerAutomationJobData, string, typeof JOB_NAME>(QUEUE_NAME, {
		connection: getRedisConnection()
	});
	return producer;
}

export async function enqueueScheduledPlayerAutomation(): Promise<string> {
	let seasonNote = '';
	try {
		const season = await syncSeason();
		if (season.flipped) seasonNote = ` · season ${season.from} -> ${season.to}`;
	} catch (error) {
		logger.warn('No pude revisar el cambio de season antes de encolar la automatización.', error);
	}

	const accounts = await container.prisma.orm.public.RiotAccount.select('puuid').all();
	if (accounts.length === 0) return `No linked accounts to automate${seasonNote}.`;

	await getProducer().addBulk(
		accounts.map(({ puuid }) => ({
			name: JOB_NAME,
			data: { puuid },
			opts: {
				jobId: `player-automation-${puuid}`,
				attempts: 3,
				backoff: { type: 'exponential', delay: 5_000 },
				removeOnComplete: true,
				removeOnFail: true
			}
		}))
	);

	return `Dispatched player automation sweep for ${accounts.length} accounts${seasonNote}.`;
}

async function processPlayerAutomation(job: Job<PlayerAutomationJobData, string, typeof JOB_NAME>): Promise<string> {
	if (!container.client?.isReady()) {
		throw new Error('Discord client is not ready; player automation cannot update guilds.');
	}

	const result = await refreshPlayerAutomation(job.data.puuid);
	if (result.eloFailed) {
		throw new Error(`ELO lookup failed for player automation account ${job.data.puuid}.`);
	}

	const changes = result.elo + result.region + result.otp + result.lane + result.distinctions;
	return `Player automation completed for ${job.data.puuid} (${changes} role/distinction changes).`;
}

export async function startPlayerAutomationWorker(): Promise<void> {
	if (worker) return;
	if (workerStartPromise) return workerStartPromise;

	const starting = startPlayerAutomationWorkerInternal();
	workerStartPromise = starting;
	try {
		await starting;
	} finally {
		if (workerStartPromise === starting) workerStartPromise = undefined;
	}
}

async function startPlayerAutomationWorkerInternal(): Promise<void> {
	const queue = new Queue<PlayerAutomationJobData, string, typeof JOB_NAME>(QUEUE_NAME, {
		connection: getRedisConnection()
	});
	let nextWorker: PlayerAutomationWorker | undefined;

	try {
		await queue.setGlobalConcurrency(1);
		nextWorker = new Worker<PlayerAutomationJobData, string, typeof JOB_NAME>(QUEUE_NAME, processPlayerAutomation, {
			connection: getRedisConnection(),
			concurrency: 1,
			name: 'capygg-player-automation-worker'
		});
		nextWorker.on('completed', (job, result) => logger.info(`${job.name} completed: ${result}`));
		nextWorker.on('failed', (job, error) => logger.error(`Player automation failed for ${job?.data.puuid ?? 'unknown account'}.`, error));
		nextWorker.on('error', (error) => logger.error('Player automation queue worker error.', error));
		await nextWorker.waitUntilReady();

		worker = nextWorker;
		workerQueue = queue;
		logger.info('Discord player automation queue worker is ready; global concurrency is 1.');
	} catch (error) {
		const cleanup = await Promise.allSettled([...(nextWorker ? [nextWorker.close()] : []), queue.close()]);
		const failures = cleanup.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
		if (failures.length) {
			throw new AggregateError([error, ...failures], 'Player automation worker startup and cleanup both failed.');
		}
		throw error;
	}
}

export async function stopPlayerAutomationWorker(): Promise<void> {
	const errors: unknown[] = [];
	if (workerStartPromise) {
		await workerStartPromise.catch((error: unknown) => errors.push(error));
	}

	const currentWorker = worker;
	const currentQueue = workerQueue;
	worker = undefined;
	workerQueue = undefined;

	const results = await Promise.allSettled([...(currentWorker ? [currentWorker.close()] : []), ...(currentQueue ? [currentQueue.close()] : [])]);
	const failures = [...errors, ...results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []))];
	if (failures.length) {
		throw new AggregateError(failures, 'Failed to close player automation worker resources.');
	}
}

export async function closePlayerAutomationQueueProducer(): Promise<void> {
	if (!producer) return;
	const current = producer;
	producer = undefined;
	await current.close();
}
