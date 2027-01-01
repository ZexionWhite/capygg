import { Redis } from 'ioredis';
import { createLogger } from '../logger.js';
import { getRedisConnection } from '../redis.js';
import { logStore } from './store.js';
import type { LogEvent } from './events.js';

const CHANNEL = 'capygg:app-logs';
const logger = createLogger('logs.remote');
const levels = new Set(['trace', 'debug', 'info', 'warn', 'error', 'fatal']);

function isAppLog(value: unknown): value is Extract<LogEvent, { type: 'APP_LOG' }> {
	if (!value || typeof value !== 'object') return false;
	const event = value as Record<string, unknown>;
	return (
		event.type === 'APP_LOG' &&
		typeof event.timestamp === 'number' &&
		typeof event.level === 'string' &&
		levels.has(event.level) &&
		typeof event.scope === 'string' &&
		typeof event.message === 'string'
	);
}

export async function startRemoteLogSubscription(): Promise<() => Promise<void>> {
	const url = process.env.REDIS_URL;
	if (!url) throw new Error('REDIS_URL must be configured before subscribing to worker logs.');

	const subscriber = new Redis(url, { maxRetriesPerRequest: null, enableReadyCheck: true });
	subscriber.on('error', (error: Error) => logger.error('Worker log subscription Redis error.', error));
	subscriber.on('message', (channel: string, payload: string) => {
		if (channel !== CHANNEL) return;
		try {
			const event: unknown = JSON.parse(payload);
			if (!isAppLog(event)) throw new Error('Received an invalid worker log event.');
			logStore.push(event);
		} catch (error) {
			logger.warn('Could not decode a worker log event.', error);
		}
	});

	try {
		await subscriber.subscribe(CHANNEL);
	} catch (error) {
		subscriber.disconnect();
		throw error;
	}

	let stopped = false;
	return async () => {
		if (stopped) return;
		stopped = true;
		subscriber.disconnect();
	};
}

export function publishRemoteLog(event: Extract<LogEvent, { type: 'APP_LOG' }>): void {
	const message = JSON.stringify(event);
	const reportFailure = (error: unknown) => {
		process.stderr.write(`Failed to publish worker log: ${error instanceof Error ? error.message : String(error)}\n`);
	};
	try {
		void getRedisConnection().publish(CHANNEL, message).catch(reportFailure);
	} catch (error) {
		reportFailure(error);
	}
}
