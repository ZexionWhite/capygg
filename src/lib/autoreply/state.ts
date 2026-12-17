import { container } from '@sapphire/framework';
import { createLogger } from '../logger.js';
import { clearGuildBaits } from './conversations.js';

const log = createLogger('autoreply');

/** Servidores con el autoreply prendido. Es chico, así que se guarda entero en memoria. */
const enabledGuilds = new Set<string>();
/** Servidores donde, además, puede hacer timeout a quien lo insulta de verdad. */
const timeoutGuilds = new Set<string>();
/** Servidores donde, además, contesta la IA cuando lo mencionan. */
const aiGuilds = new Set<string>();
let loading: Promise<void> | null = null;
/** Si la lectura falla (por ejemplo, falta aplicar una migración) no se reintenta en cada mensaje, sino cada tanto. */
const RETRY_AFTER_MS = 60_000;
let retryAt = 0;

/** Carga el estado desde la base una sola vez; si falla, se vuelve a intentar pasado un minuto (no en cada mensaje). */
export function ensureAutoReplyLoaded(): Promise<void> {
	if (loading) return loading;
	if (Date.now() < retryAt) return Promise.resolve();

	loading = container.prisma.guild
		.findMany({
			where: { OR: [{ autoReplyEnabled: true }, { autoReplyTimeouts: true }, { aiEnabled: true }] },
			select: { id: true, autoReplyEnabled: true, autoReplyTimeouts: true, aiEnabled: true }
		})
		.then((rows: Array<{ id: string; autoReplyEnabled: boolean; autoReplyTimeouts: boolean; aiEnabled: boolean }>) => {
			for (const row of rows) {
				if (row.autoReplyEnabled) enabledGuilds.add(row.id);
				if (row.autoReplyTimeouts) timeoutGuilds.add(row.id);
				if (row.aiEnabled) aiGuilds.add(row.id);
			}
		})
		.catch((error: unknown) => {
			loading = null;
			retryAt = Date.now() + RETRY_AFTER_MS;
			log.warn('No pude leer el estado del autoreply (¿falta correr "npx prisma migrate deploy"?).', error);
		});

	return loading;
}

export function isAutoReplyEnabled(guildId: string): boolean {
	return enabledGuilds.has(guildId);
}

export async function setAutoReplyEnabled(guildId: string, enabled: boolean): Promise<void> {
	await container.prisma.guild.upsert({
		where: { id: guildId },
		create: { id: guildId, autoReplyEnabled: enabled },
		update: { autoReplyEnabled: enabled }
	});

	if (enabled) enabledGuilds.add(guildId);
	else {
		enabledGuilds.delete(guildId);
		clearGuildBaits(guildId);
	}
}

export function isAutoReplyTimeoutsEnabled(guildId: string): boolean {
	return timeoutGuilds.has(guildId);
}

export async function setAutoReplyTimeoutsEnabled(guildId: string, enabled: boolean): Promise<void> {
	await container.prisma.guild.upsert({
		where: { id: guildId },
		create: { id: guildId, autoReplyTimeouts: enabled },
		update: { autoReplyTimeouts: enabled }
	});

	if (enabled) timeoutGuilds.add(guildId);
	else timeoutGuilds.delete(guildId);
}

export function isAiEnabled(guildId: string): boolean {
	return aiGuilds.has(guildId);
}

export async function setAiEnabled(guildId: string, enabled: boolean): Promise<void> {
	await container.prisma.guild.upsert({
		where: { id: guildId },
		create: { id: guildId, aiEnabled: enabled },
		update: { aiEnabled: enabled }
	});

	if (enabled) aiGuilds.add(guildId);
	else aiGuilds.delete(guildId);
}
