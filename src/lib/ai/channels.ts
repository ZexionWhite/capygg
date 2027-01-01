import { container } from '@sapphire/framework';
import { PermissionFlagsBits, type Channel } from 'discord.js';

/**
 * Canales privados (staff, moderación, etc.). Un canal es privado si un admin lo marcó con `/ia canal-privado` o si
 * `@everyone` no puede verlo en Discord. Lo que pasa en un canal privado solo se usa ahí: la memoria que se
 * arma desde él queda atada a ese canal, y en los demás no existe.
 */
const key = (guildId: string, channelId: string) => `${guildId}:${channelId}`;

const marked = new Set<string>();
let loaded: Promise<void> | null = null;

function load(): Promise<void> {
	const existing = loaded;
	if (existing) return existing;

	const loading = container.prisma.orm.public.AiPrivateChannel.select('guildId', 'channelId')
		.all()
		.toArray()
		.then((rows) => {
			for (const row of rows) marked.add(key(row.guildId, row.channelId));
		})
		.catch((error: unknown) => {
			loaded = null;
			container.logger.warn('No pude leer los canales privados.', error);
		});
	loaded = loading;
	return loading;
}

export async function setPrivateChannel(guildId: string, channelId: string, createdBy: string, value: boolean): Promise<void> {
	if (value) {
		await container.prisma.orm.public.AiPrivateChannel.upsert({ create: { guildId, channelId, createdBy }, update: {} });
	} else {
		await container.prisma.orm.public.AiPrivateChannel.where({ guildId, channelId }).deleteAll();
	}

	await load();
	if (value) marked.add(key(guildId, channelId));
	else marked.delete(key(guildId, channelId));
}

/** Canales marcados a mano en un servidor. */
export async function listMarkedChannels(guildId: string): Promise<string[]> {
	await load();
	return [...marked].filter((entry) => entry.startsWith(`${guildId}:`)).map((entry) => entry.slice(guildId.length + 1));
}

/** `true` si `@everyone` no puede ver el canal (los hilos heredan el permiso de su canal padre). */
function hiddenFromEveryone(channel: Channel): boolean {
	try {
		const anyChannel = channel as Channel & { isThread?: () => boolean; parent?: Channel | null };
		const base = anyChannel.isThread?.() && anyChannel.parent ? anyChannel.parent : channel;
		const guild = (base as { guild?: { roles: { everyone: never } } }).guild;
		const permissions = (base as { permissionsFor?: (role: never) => { has: (flag: bigint) => boolean } | null }).permissionsFor?.(guild!.roles.everyone);
		return permissions ? !permissions.has(PermissionFlagsBits.ViewChannel) : false;
	} catch {
		return false;
	}
}

/** Si el canal es privado, por marca manual o porque `@everyone` no lo ve. */
export async function isPrivateChannel(channel: Channel & { guildId?: string; parentId?: string | null }): Promise<boolean> {
	await load();
	const guildId = channel.guildId;
	if (guildId) {
		if (marked.has(key(guildId, channel.id))) return true;
		if (channel.parentId && marked.has(key(guildId, channel.parentId))) return true;
	}
	return hiddenFromEveryone(channel);
}
