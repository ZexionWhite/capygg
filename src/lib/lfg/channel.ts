import { container } from '@sapphire/framework';
import { PermissionFlagsBits, type Channel, type Guild, type GuildTextBasedChannel } from 'discord.js';

const REQUIRED = [
	[PermissionFlagsBits.ViewChannel, 'ver el canal'],
	[PermissionFlagsBits.SendMessages, 'enviar mensajes'],
	[PermissionFlagsBits.AttachFiles, 'adjuntar archivos']
] as const;

/** Dice qué permisos le faltan al bot en un canal (vacío si tiene todo lo necesario). */
export function missingChannelPermissions(guild: Guild, channel: GuildTextBasedChannel): string[] {
	const permissions = guild.members.me ? channel.permissionsFor(guild.members.me) : null;
	return REQUIRED.filter(([flag]) => !permissions?.has(flag)).map(([, label]) => label);
}

/** Canal donde se publican /lfg y /duo: el configurado con /set-lfg-channel o, si no hay, el actual. */
export async function resolveLfgChannel(guild: Guild, fallback: Channel | null): Promise<{ channel: GuildTextBasedChannel } | { error: string }> {
	const stored = await container.prisma.orm.public.Guild.where({ id: guild.id }).first();
	const configured = stored?.lfgChannelId ? await guild.channels.fetch(stored.lfgChannelId).catch(() => null) : null;
	const channel = configured ?? fallback;

	if (!channel || !channel.isTextBased() || channel.isDMBased()) return { error: 'No encontré un canal de texto donde publicar la búsqueda.' };

	const missing = missingChannelPermissions(guild, channel);
	if (missing.length > 0) return { error: `No puedo publicar en ${channel}: me falta permiso para ${missing.join(' y ')}.` };

	return { channel };
}
