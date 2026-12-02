import { container } from '@sapphire/framework';
import { syncQueuePreferenceRoles } from './roles.js';

export interface NotificationPreference {
	lfgPings: boolean;
	duoDms: boolean;
	lastDuoDmAt: Date | null;
}

/** Las preferencias vienen activadas por defecto: si la persona nunca las tocó, se usan estos valores. */
export const DEFAULT_NOTIFICATIONS: NotificationPreference = { lfgPings: true, duoDms: true, lastDuoDmAt: null };

export async function getNotificationPreference(discordId: string): Promise<NotificationPreference> {
	const row = await container.prisma.userNotificationPreference.findUnique({ where: { discordId } });
	return row ? { lfgPings: row.lfgPings, duoDms: row.duoDms, lastDuoDmAt: row.lastDuoDmAt } : { ...DEFAULT_NOTIFICATIONS };
}

export async function setNotificationPreference(discordId: string, patch: Partial<Pick<NotificationPreference, 'lfgPings' | 'duoDms'>>): Promise<NotificationPreference> {
	const row = await container.prisma.userNotificationPreference.upsert({
		where: { discordId },
		create: { discordId, ...patch },
		update: patch
	});
	return { lfgPings: row.lfgPings, duoDms: row.duoDms, lastDuoDmAt: row.lastDuoDmAt };
}

/**
 * Aplica la preferencia de pings de LFG: los roles de cola son los que reciben el ping, así que se
 * sacan o se devuelven en todos los servidores donde el bot y la persona coinciden.
 */
export async function syncLfgPingRoles(discordId: string): Promise<void> {
	for (const guild of container.client.guilds.cache.values()) {
		if (!guild.members.cache.has(discordId) && !(await guild.members.fetch(discordId).catch(() => null))) continue;
		await syncQueuePreferenceRoles(guild, discordId).catch((error) => container.logger.warn(`No pude sincronizar los roles de cola en ${guild.id}.`, error));
	}
}

export async function markDuoDmSent(discordIds: readonly string[]): Promise<void> {
	if (discordIds.length === 0) return;
	const now = new Date();
	await Promise.all(
		discordIds.map((discordId) =>
			container.prisma.userNotificationPreference.upsert({ where: { discordId }, create: { discordId, lastDuoDmAt: now }, update: { lastDuoDmAt: now } })
		)
	);
}
