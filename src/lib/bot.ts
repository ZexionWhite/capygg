import { container, LogLevel, SapphireClient } from '@sapphire/framework';
import { GatewayIntentBits } from 'discord.js';
import { prisma } from './prisma.js';
import { instrumentLogger, telemetry } from './telemetry.js';
import { stopCronJobs } from './scheduler.js';
import { logCommand } from './logging/index.js';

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
			GatewayIntentBits.Guilds,
			GatewayIntentBits.MessageContent
		],
		loadMessageCommandListeners: true
	});

	instrumentLogger(instance.logger, silentLogs);
	if (container.logger !== instance.logger) instrumentLogger(container.logger, silentLogs);
	instrumentDiscordRest(instance);
	instance.on('interactionCreate', (interaction) => {
		if (interaction.isChatInputCommand()) {
			telemetry.recordCommand();
			const commandName = interaction.commandName;
			const subcommand = interaction.options.getSubcommand(false);
			const guildId = interaction.guildId;
			const userId = interaction.user.id;
			const args: Record<string, unknown> = {};
			for (const option of interaction.options.data) {
				if (option.type === 1 || option.type === 2) continue; // subcommand/subcommandgroup
				if (option.value !== undefined) args[option.name] = option.value;
			}

			logCommand({
				userId,
				guildId,
				command: commandName,
				subcommand: subcommand ?? undefined,
				args,
				durationMs: 0,
				success: true,
				error: undefined
			});
		}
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
	stopCronJobs();
	if (client) {
		const current = client;
		client = null;
		await current.destroy();
	}
	await prisma.$disconnect();
}
