import './lib/setup.js';
import './lib/container.js';
import { validateConfig } from './lib/config.js';
import { startBot, stopBot } from './lib/bot.js';
import { createLogger } from './lib/logger.js';

const logger = createLogger('main');
// Validate config at startup — fails fast if required env vars are missing/invalid
validateConfig();

void startBot().catch(async (error: unknown) => {
	logger.error('Failed to start the bot.', error);
	try {
		await stopBot();
	} catch (cleanupError) {
		logger.error('Bot startup cleanup failed.', cleanupError);
	}
	process.exitCode = 1;
});

let shutdownPromise: Promise<void> | undefined;
const shutdown = (signal: string): Promise<void> => {
	shutdownPromise ??= (async () => {
		logger.info(`Received ${signal}; shutting down the bot.`);
		try {
			await stopBot();
		} catch (error) {
			logger.error('Bot shutdown failed.', error);
			process.exitCode = 1;
		}
	})();
	return shutdownPromise;
};

process.once('SIGINT', () => void shutdown('SIGINT'));
process.once('SIGTERM', () => void shutdown('SIGTERM'));
