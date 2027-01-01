import { container } from '@sapphire/framework';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Guild, GuildMember } from 'discord.js';
import type { Models } from '../../prisma/contract.js';
import { syncQueuePreferenceRoles } from '../roles.js';
import { refreshPlayerAutomation, type AutomationResult } from './automation.js';

type RiotAccount = Scalars<Models.public_RiotAccount>;

/** `true` si la persona ya tiene en este servidor el rol de la región de su cuenta (la señal de que ya está al día acá). */
export async function hasRegionRole(guild: Guild, member: GuildMember, region: string): Promise<boolean> {
	const stored = await container.prisma.orm.public.GuildRole.where({ guildId: guild.id, key: region }).first();
	return Boolean(stored && member.roles.cache.has(stored.roleId));
}

export interface GuildSyncResult extends AutomationResult {
	/** `true` si, después de sincronizar, la persona tiene el rol de región de su cuenta en este servidor. */
	regionRole: boolean;
}

/**
 * Le da a una cuenta ya vinculada sus roles en un servidor: región, elo, posición, OTP, distinciones y colas.
 * Sirve para quien verificó en otro servidor y recién ahora entra a este, y para /force-verify.
 */
export async function applyAccountToGuild(guild: Guild, member: GuildMember, account: RiotAccount): Promise<GuildSyncResult> {
	// La automatización solo recorre servidores registrados en la base.
	await container.prisma.orm.public.Guild.where({ id: guild.id }).upsert({ create: { id: guild.id }, update: {} });

	const result = await refreshPlayerAutomation(account.puuid, { guildId: guild.id, priority: 'normal' });
	await syncQueuePreferenceRoles(guild, member.id).catch((error) => container.logger.warn(`${guild.id}: no pude sincronizar los roles de cola.`, error));

	// discord.js no actualiza el miembro en caché al agregar un rol hasta que llega el evento del gateway: se vuelve a pedir.
	const fresh = await guild.members.fetch({ user: member.id, force: true }).catch(() => member);
	return { ...result, regionRole: await hasRegionRole(guild, fresh, account.region) };
}
