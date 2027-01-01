import { Redis } from 'ioredis';
import { createLogger } from './logger.js';

const logger = createLogger('redis');
let connection: Redis | undefined;

export function getRedisConnection(): Redis {
	if (connection && connection.status !== 'end') return connection;

	const url = process.env.REDIS_URL;
	if (!url) throw new Error('REDIS_URL must be configured before connecting to Redis.');

	connection = new Redis(url, { maxRetriesPerRequest: null, enableReadyCheck: true });
	connection.on('error', (error: Error) => logger.error('Redis connection error.', error));
	connection.on('reconnecting', (delay: number) => logger.warn(`Redis reconnecting in ${delay}ms.`));
	return connection;
}

export async function closeRedisConnection(): Promise<void> {
	if (!connection || connection.status === 'end') return;
	const current = connection;
	connection = undefined;
	if (current.status === 'ready') await current.quit();
	else current.disconnect();
}
