import './lib/setup.js';
import { container, LogLevel } from '@sapphire/framework';
import { Logger } from '@sapphire/plugin-logger';
import { createLogger } from './lib/logger.js';
import { validateWorkerConfig } from './lib/config.js';
import { closeRedisConnection } from './lib/redis.js';
import { prisma } from './lib/prisma.js';
import { startRiotDataWorker } from './lib/riot/data-sync-worker.js';
import { instrumentLogger } from './lib/telemetry.js';

const logLevels: Record<string, LogLevel> = {
	trace: LogLevel.Trace,
	debug: LogLevel.Debug,
	info: LogLevel.Info,
	warn: LogLevel.Warn,
	error: LogLevel.Error,
	fatal: LogLevel.Fatal,
	none: LogLevel.None
};
const configuredLogLevel = (process.env.LOG_LEVEL?.trim() || (process.env.NODE_ENV === 'production' ? 'info' : 'debug')).toLowerCase();
container.logger ??= new Logger({ level: logLevels[configuredLogLevel] ?? LogLevel.Info });

const logger = createLogger('worker');
validateWorkerConfig();
container.prisma = prisma;
instrumentLogger(container.logger, false, { publishRemote: true });

let stopWorker: (() => Promise<void>) | undefined;
let shuttingDown = false;
let shutdownPromise: Promise<void> | undefined;

const startupPromise = startRiotDataWorker().then(async (stop) => {
	stopWorker = stop;
	if (shuttingDown) {
		stopWorker = undefined;
		await stop();
	}
}).catch(async (error: unknown) => {
	logger.error('Riot data worker failed to start.', error);
	process.exitCode = 1;
	const results = await Promise.allSettled([prisma.close(), closeRedisConnection()]);
	for (const result of results) {
		if (result.status === 'rejected') logger.error('Worker startup cleanup failed.', result.reason);
	}
});

async function shutdown(signal: string): Promise<void> {
	if (shutdownPromise) return shutdownPromise;
	shuttingDown = true;
	logger.info(`Received ${signal}; stopping Riot data worker.`);
	shutdownPromise = (async () => {
		await startupPromise;
		try {
			await stopWorker?.();
		} finally {
			try {
				await prisma.close();
			} finally {
				await closeRedisConnection();
			}
		}
	})();
	return shutdownPromise;
}

process.once('SIGINT', () => void shutdown('SIGINT').catch((error: unknown) => {
	logger.error('Worker shutdown failed.', error);
	process.exitCode = 1;
}));
process.once('SIGTERM', () => void shutdown('SIGTERM').catch((error: unknown) => {
	logger.error('Worker shutdown failed.', error);
	process.exitCode = 1;
}));
