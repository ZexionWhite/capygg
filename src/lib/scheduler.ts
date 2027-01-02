import { schedule } from 'node-cron';
import { createLogger } from './logger.js';
import { withDistributedCronSlot } from './riot/distributed-request-limiter.js';

const logger = createLogger('cron');

interface CronJobOptions {
	runOnStart?: boolean;
	timezone?: string;
	/** Tarea corta que no debe esperar un cupo compartido con las sincronizaciones largas del worker. */
	skipCronSlot?: boolean;
}

interface RegisteredJob {
	name: string;
	task: ReturnType<typeof schedule> | null;
	managed: boolean;
	expression: string;
	timezone?: string;
	registeredAt: number;
	lastRunAt: number | null;
	lastDurationMs: number | null;
	runCount: number;
	failureCount: number;
	running: boolean;
	lastStatus: 'scheduled' | 'running' | 'success' | 'failed' | 'skipped';
	lastSummary: string | null;
	activePromise: Promise<void> | null;
	execute: () => Promise<void>;
}

export interface CronJobSnapshot {
	name: string;
	expression: string;
	managed: boolean;
	timezone?: string;
	registeredAt: number;
	lastRunAt: number | null;
	lastDurationMs: number | null;
	runCount: number;
	failureCount: number;
	running: boolean;
	lastStatus: RegisteredJob['lastStatus'];
	lastSummary: string | null;
	nextRunAt: number | null;
}

const jobs = new Map<string, RegisteredJob>();

export function scheduleCronJob(
	name: string,
	expression: string,
	handler: () => Promise<string | void>,
	options: CronJobOptions = {}
): void {
	registerJob(name, expression, handler, options, false);
}

export function registerManagedCronJob(name: string, expression: string, handler: () => Promise<string | void>): void {
	registerJob(name, expression, handler, {}, true);
}

function registerJob(
	name: string,
	expression: string,
	handler: () => Promise<string | void>,
	options: CronJobOptions,
	managed: boolean
): void {
	jobs.get(name)?.task?.stop();
	const job: RegisteredJob = {
		name,
		task: null,
		managed,
		expression,
		timezone: options.timezone,
		registeredAt: Date.now(),
		lastRunAt: null,
		lastDurationMs: null,
		runCount: 0,
		failureCount: 0,
		running: false,
		lastStatus: 'scheduled',
		lastSummary: null,
		activePromise: null,
		execute: async () => {
			if (job.running) {
				job.lastStatus = 'skipped';
				logger.warn(`${name} skipped: previous execution is still running.`);
				return;
			}
			job.running = true;
			job.lastStatus = 'running';
			job.lastRunAt = Date.now();
			job.runCount++;
			const startedAt = Date.now();
			logger.info(`${name} started.`);
			try {
				const summary = options.skipCronSlot ? await handler() : await withDistributedCronSlot(handler);
				job.lastDurationMs = Date.now() - startedAt;
				job.lastStatus = 'success';
				job.lastSummary = summary ?? null;
				logger.info(`${name} completed in ${job.lastDurationMs}ms${summary ? ` · ${summary}` : ''}.`);
			} catch (error) {
				job.lastDurationMs = Date.now() - startedAt;
				job.lastStatus = 'failed';
				job.failureCount++;
				job.lastSummary = error instanceof Error ? error.message : String(error);
				logger.error(`${name} failed after ${job.lastDurationMs}ms.`, error);
			} finally {
				job.running = false;
			}
		}
	};

	if (!managed) {
		job.task = schedule(
			expression,
			() => void invoke(job),
			options.timezone ? { timezone: options.timezone } : undefined
		);
	}
	jobs.set(name, job);
	logger.info(`${name} ${managed ? 'registered as a durable worker schedule' : `scheduled (${expression})${options.timezone ? ` · ${options.timezone}` : ''}`}.`);
	if (options.runOnStart && !managed) void invoke(job);
}

function invoke(job: RegisteredJob): Promise<void> {
	if (job.running) {
		job.lastStatus = 'skipped';
		logger.warn(`${job.name} skipped: previous execution is still running.`);
		return Promise.resolve();
	}
	const execution = job.execute();
	job.activePromise = execution;
	const clearActive = () => {
		if (job.activePromise === execution) job.activePromise = null;
	};
	void execution.then(clearActive, clearActive);
	return execution;
}

export function getCronJobs(): CronJobSnapshot[] {
	return [...jobs.entries()].map(([name, job]) => {
		let nextRunAt: number | null = null;
		if (job.task) {
			const task = job.task as unknown as { getNextRun?: () => Date | null };
			try {
				const next = task.getNextRun?.();
				if (next instanceof Date) nextRunAt = next.getTime();
			} catch {
				// Some node-cron versions do not expose the next scheduled date.
			}
		}
		return {
			name,
			expression: job.expression,
			managed: job.managed,
			timezone: job.timezone,
			registeredAt: job.registeredAt,
			lastRunAt: job.lastRunAt,
			lastDurationMs: job.lastDurationMs,
			runCount: job.runCount,
			failureCount: job.failureCount,
			running: job.running,
			lastStatus: job.lastStatus,
			lastSummary: job.lastSummary,
			nextRunAt
		};
	});
}

export async function runCronJob(name: string): Promise<boolean> {
	const job = jobs.get(name);
	if (!job || job.running) return false;
	await invoke(job);
	return true;
}

export async function stopCronJobs(): Promise<void> {
	const active: Promise<void>[] = [];
	for (const [name, job] of jobs) {
		job.task?.stop();
		if (job.activePromise) active.push(job.activePromise);
		logger.info(`${name} stopped.`);
	}
	jobs.clear();
	await Promise.all(active);
}
