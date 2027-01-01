import { container, LogLevel, SapphireClient } from '@sapphire/framework';
import { GatewayIntentBits, Partials } from 'discord.js';
import { prisma } from './prisma.js';
import { closeRedisConnection } from './redis.js';
import { closeRiotDataQueueProducer } from './riot/data-sync-queue.js';
import { stopPlayerAutomationWorker } from './player/automation-queue.js';
import { instrumentLogger, telemetry } from './telemetry.js';
import { stopCronJobs } from './scheduler.js';

container.prisma = prisma;

let client: SapphireClient | null = null;
let loginPromise: Promise<SapphireClient> | null = null;

function getConfiguredLogLevel(): string {
	return (process.env.LOG_LEVEL?.trim() || (process.env.NODE_ENV === 'production' ? 'info' : 'debug')).toLowerCase();
}

function createClient(silentLogs: boolean): SapphireClient {
	const configuredLogLevel = getConfiguredLogLevel();
	const logLevels: Record<string, LogLevel> = {
		trace: LogLevel.Trace,
		debug: LogLevel.Debug,
		info: LogLevel.Info,
		warn: LogLevel.Warn,
		error: LogLevel.Error,
		fatal: LogLevel.Fatal,
		none: LogLevel.None
	};
	const instance = new SapphireClient({
		defaultPrefix: '!',
		caseInsensitiveCommands: true,
		logger: { level: logLevels[configuredLogLevel] ?? LogLevel.Info },
		intents: [
			GatewayIntentBits.DirectMessages,
			GatewayIntentBits.GuildMessages,
			GatewayIntentBits.GuildMembers,
			GatewayIntentBits.GuildVoiceStates,
			GatewayIntentBits.GuildMessageReactions,
			GatewayIntentBits.Guilds,
			GatewayIntentBits.MessageContent
		],
		// Para que las reacciones a mensajes viejos (anteriores al último reinicio) también lleguen.
		partials: [Partials.Message, Partials.Reaction],
		loadMessageCommandListeners: true
	});

	instrumentLogger(instance.logger, silentLogs);
	if (container.logger !== instance.logger) instrumentLogger(container.logger, silentLogs);
	instrumentDiscordRest(instance);
	// El log de cada comando (duración real y resultado) lo hace el listener chatInputCommandLog.
	instance.on('interactionCreate', (interaction) => {
		if (interaction.isChatInputCommand()) telemetry.recordCommand();
	});
	return instance;
}

function instrumentDiscordRest(instance: SapphireClient): void {
	const rest = instance.rest as unknown as { request: (...args: unknown[]) => Promise<unknown> };
	const original = rest.request.bind(rest);
	rest.request = async (...args: unknown[]) => {
		const startedAt = Date.now();
		let status = 200;
		try {
			return await original(...args);
		} catch (error) {
			status = 500;
			const candidate = error as { status?: number; code?: number };
			if (typeof candidate?.status === 'number') status = candidate.status;
			else if (typeof candidate?.code === 'number' && candidate.code >= 400) status = candidate.code;
			throw error;
		} finally {
			const endpoint = args[0] instanceof URL ? args[0].pathname : typeof args[0] === 'string' ? args[0] : 'unknown';
			telemetry.recordApiRequest('discord', Date.now() - startedAt, status, endpoint);
		}
	};
}

export async function startBot(options: { silentLogs?: boolean } = {}): Promise<SapphireClient> {
	if (client?.isReady()) return client;
	if (loginPromise) return loginPromise;
	const instance = client ?? createClient(options.silentLogs ?? false);
	client = instance;
	loginPromise = (async () => {
		try {
			instance.logger.info(`Logging in (LOG_LEVEL=${getConfiguredLogLevel()})`);
			await instance.login();
			instance.logger.info('CapyGG connected to Discord Gateway.');
			return instance;
		} catch (error) {
			instance.logger.fatal(error);
			await instance.destroy();
			client = null;
			throw error;
		} finally {
			loginPromise = null;
		}
	})();
	return loginPromise;
}

export function getBotClient(): SapphireClient | null {
	return client;
}

export async function stopBot(): Promise<void> {
	const errors: unknown[] = [];
	await stopCronJobs().catch((error: unknown) => errors.push(error));
	await stopPlayerAutomationWorker().catch((error: unknown) => errors.push(error));
	if (client) {
		const current = client;
		client = null;
		await current.destroy().catch((error: unknown) => errors.push(error));
	}
	try {
		await closeRiotDataQueueProducer();
	} catch (error) {
		errors.push(error);
	}
	try {
		await prisma.close();
	} catch (error) {
		errors.push(error);
	}
	try {
		await closeRedisConnection();
	} catch (error) {
		errors.push(error);
	}
	if (errors.length) throw new AggregateError(errors, 'One or more CapyGG shutdown tasks failed.');
}
