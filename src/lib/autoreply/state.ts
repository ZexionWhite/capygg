import { container } from '@sapphire/framework';
import { createLogger } from '../logger.js';
import { clearGuildBaits } from './conversations.js';

const log = createLogger('autoreply');

/** Servidores con el autoreply prendido. Es chico, así que se guarda entero en memoria. */
const enabledGuilds = new Set<string>();
let loading: Promise<void> | null = null;
/** Si la lectura falla (por ejemplo, falta aplicar una migración) no se reintenta en cada mensaje, sino cada tanto. */
const RETRY_AFTER_MS = 60_000;
let retryAt = 0;

/** Carga el estado desde la base una sola vez; si falla, se vuelve a intentar pasado un minuto (no en cada mensaje). */
export function ensureAutoReplyLoaded(): Promise<void> {
	if (loading) return loading;
	if (Date.now() < retryAt) return Promise.resolve();

	loading = container.prisma.guild
		.findMany({ where: { autoReplyEnabled: true }, select: { id: true } })
		.then((rows: Array<{ id: string }>) => {
			for (const row of rows) enabledGuilds.add(row.id);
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
