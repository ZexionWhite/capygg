import './lib/setup.js';
import './lib/container.js';
import { validateConfig } from './lib/config.js';
import { startBot, stopBot } from './lib/bot.js';

// Validate config at startup — fails fast if required env vars are missing/invalid
validateConfig();

void startBot().catch(async () => {
	await stopBot().catch(() => undefined);
	process.exitCode = 1;
});

const shutdown = async () => {
	await stopBot().catch(() => undefined);
	process.exit(0);
};

process.once('SIGINT', () => void shutdown());
process.once('SIGTERM', () => void shutdown());
