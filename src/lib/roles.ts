import { container } from '@sapphire/framework';
import { DiscordAPIError, resolveColor, type Guild, type GuildMember, type Role } from 'discord.js';
import { ELO_TIERS, LEGACY_ROLE_KEYS, REGIONS } from './constants.js';
import type { EloTier, Region } from './types/index.js';
import { createLogger } from './logger.js';

const logger = createLogger('roles');

export type RoleKind = 'ELO' | 'REGION' | 'LANE' | 'QUEUE' | 'SPECIAL' | 'DISTINCTION' | 'FORMER';

export interface RoleDefinition {
	/** Identificador estable guardado en la base. Si se cambia, hay que registrar el cambio en LEGACY_ROLE_KEYS. */
	key: string;
	kind: RoleKind;
	/** Nombre visible del rol en Discord (por ahora igual a la key). */
	name: string;
	/** `null` = el bot no toca el color del rol. */
	color: number | null;
}

export type RoleSyncOutcome = 'created' | 'updated' | 'reused';

/** Todos los roles que el bot gestiona. Las próximas features (posiciones, colas) se suman acá. */
export function roleDefinitions(): RoleDefinition[] {
	const elo = (Object.keys(ELO_TIERS) as EloTier[]).map(
		(tier): RoleDefinition => ({ key: tier, kind: 'ELO', name: tier, color: resolveColor(ELO_TIERS[tier].color) })
	);
	const regions = (Object.keys(REGIONS) as Region[]).map((region): RoleDefinition => ({ key: region, kind: 'REGION', name: region, color: null }));
	const lanes: RoleDefinition[] = [
		{ key: 'LANE_TOP', kind: 'LANE', name: 'Top', color: null },
		{ key: 'LANE_JUNGLE', kind: 'LANE', name: 'Jungle', color: null },
		{ key: 'LANE_MID', kind: 'LANE', name: 'Mid', color: null },
		{ key: 'LANE_ADC', kind: 'LANE', name: 'ADC', color: null },
		{ key: 'LANE_SUPPORT', kind: 'LANE', name: 'Support', color: null }
	];
	const queues: RoleDefinition[] = [
		{ key: 'QUEUE_SOLO', kind: 'QUEUE', name: 'SoloQ', color: null },
		{ key: 'QUEUE_FLEX', kind: 'QUEUE', name: 'Flex', color: null },
		{ key: 'QUEUE_NORMALS', kind: 'QUEUE', name: 'Normals', color: null },
		{ key: 'QUEUE_ARAM', kind: 'QUEUE', name: 'ARAM', color: null }
	];
	const distinctions: RoleDefinition[] = [
		{ key: 'OTP', kind: 'SPECIAL', name: 'OTP', color: null },
		{ key: 'DIST_ARAM_PLAYER', kind: 'DISTINCTION', name: 'ARAM Player', color: null },
		{ key: 'DIST_ARAM_MAYHEM_ENJOYER', kind: 'DISTINCTION', name: 'ARAM Mayhem Enjoyer', color: null },
		{ key: 'DIST_SOLOQ_ABUSER', kind: 'DISTINCTION', name: 'SoloQ Abuser', color: null }
	];

	// Rango final de la season anterior: "Former Gold". Una persona tiene a lo sumo uno, y se reemplaza al cambiar de season.
	const former = (Object.keys(ELO_TIERS) as EloTier[])
		.filter((tier) => tier !== 'Unranked')
		.map((tier): RoleDefinition => ({ key: formerRoleKey(tier), kind: 'FORMER', name: `Former ${tier}`, color: mutedColor(ELO_TIERS[tier].color) }));

	return [...elo, ...regions, ...lanes, ...queues, ...distinctions, ...former];
}

/** Key del rol "Former" de un tier (`Gold` -> `FORMER_Gold`). */
export function formerRoleKey(tier: string): string {
	return `FORMER_${tier}`;
}

/** El color del tier apagado (mezclado con gris), para que los roles Former se lean como "del pasado". */
function mutedColor(hex: string): number {
	const base = resolveColor(hex as `#${string}`);
	const mix = (channel: number, grey: number) => Math.round(channel * 0.55 + grey * 0.45);
	const red = mix((base >> 16) & 0xff, 0x6b);
	const green = mix((base >> 8) & 0xff, 0x72);
	const blue = mix(base & 0xff, 0x80);
	return (red << 16) | (green << 8) | blue;
}

/**
 * Pasa las filas de `GuildRole` guardadas con una key vieja a la key nueva, conservando el `roleId`.
 * Solo toca la base de datos: el nombre del rol en Discord se actualiza con /setup. Es idempotente.
 * Devuelve cuántas filas procesó.
 */
export async function migrateLegacyRoleKeys(): Promise<number> {
	let processed = 0;

	for (const [legacyKey, currentKey] of Object.entries(LEGACY_ROLE_KEYS)) {
		const legacyRows = await container.prisma.orm.public.GuildRole.where({ key: legacyKey }).all();

		for (const row of legacyRows) {
			const current = await container.prisma.orm.public.GuildRole.where({ guildId: row.guildId, key: currentKey }).first();

			if (current) {
				// Ya hay un rol registrado con la key nueva: gana ese y se descarta la fila vieja.
				await container.prisma.orm.public.GuildRole.where({ id: row.id }).deleteFirst();
				logger.warn(
					`${row.guildId}: ya existía "${currentKey}", se descartó la fila vieja "${legacyKey}" (el rol ${row.roleId} queda sin gestionar).`
				);
			} else {
				await container.prisma.orm.public.GuildRole.where({ id: row.id }).updateFirst({ key: currentKey });
				logger.info(`${row.guildId}: key "${legacyKey}" migrada a "${currentKey}" (rol ${row.roleId} conservado).`);
			}
			processed++;
		}
	}

	return processed;
}

/**
 * Deja un rol de Discord alineado con su definición:
 * - Si hay un rol guardado y existe, lo reutiliza y corrige nombre/color si difieren (`updated`/`reused`).
 * - Si no hay rol guardado o fue borrado en Discord, crea uno nuevo y guarda su ID (`created`).
 */
export async function syncGuildRole(guild: Guild, definition: RoleDefinition): Promise<RoleSyncOutcome> {
	const where = { guildId: guild.id, key: definition.key };
	const stored = await container.prisma.orm.public.GuildRole.where(where).first();

	if (stored) {
		const existing = await fetchRole(guild, stored.roleId);
		if (existing) {
			if (stored.kind !== definition.kind) await container.prisma.orm.public.GuildRole.where(where).updateFirst({ kind: definition.kind });
			return (await alignRole(existing, definition)) ? 'updated' : 'reused';
		}
	}

	const role = await guild.roles.create({
		name: definition.name,
		...(definition.color === null ? {} : { color: definition.color }),
		// Los roles de cola reciben el ping de /lfg, así que tienen que poder mencionarse.
		...(definition.kind === 'QUEUE' ? { mentionable: true } : {}),
		reason: `Initial ${definition.kind.toLowerCase()} role setup`
	});

	await container.prisma.orm.public.GuildRole.upsert({
		create: { guildId: guild.id, key: definition.key, kind: definition.kind, roleId: role.id },
		update: { kind: definition.kind, roleId: role.id },
		conflictOn: ['guildId', 'key']
	});

	return 'created';
}

/** Corrige nombre y color si difieren. Devuelve `true` si tuvo que editar el rol. */
async function alignRole(role: Role, definition: RoleDefinition): Promise<boolean> {
	const changes: { name?: string; color?: number; mentionable?: boolean } = {};
	if (role.name !== definition.name) changes.name = definition.name;
	if (definition.kind === 'QUEUE' && !role.mentionable) changes.mentionable = true;
	if (definition.color !== null && role.color !== definition.color) changes.color = definition.color;
	if (Object.keys(changes).length === 0) return false;

	await role.edit({ ...changes, reason: 'CapyGG: sincronización de roles' });
	logger.info(`${role.guild.id}: rol ${role.id} actualizado (${Object.keys(changes).join(', ')}) -> "${definition.name}".`);
	return true;
}

async function fetchRole(guild: Guild, roleId: string): Promise<Role | null> {
	try {
		return await guild.roles.fetch(roleId);
	} catch (error) {
		if (error instanceof DiscordAPIError && error.code === 10011) return null;
		throw error;
	}
}

export interface ManagedRoleRemoval {
	/** Roles que se le sacaron a la persona. */
	removed: number;
	/** Keys de los roles que no se pudieron sacar (jerarquía, permisos, Discord caído...). */
	failed: string[];
}

/**
 * Saca todos los roles que gestiona CapyGG de un miembro cuando se desvincula su cuenta de Riot.
 * Un rol que falla no corta el resto: se intenta con todos y los que no salieron quedan en `failed`.
 */
export async function removeManagedPlayerRoles(guild: Guild, member: GuildMember): Promise<ManagedRoleRemoval> {
	const storedRoles = await container.prisma.orm.public.GuildRole.where({ guildId: guild.id })
		.where((role) => role.kind.in(['ELO', 'REGION', 'LANE', 'QUEUE', 'SPECIAL', 'DISTINCTION', 'FORMER']))
		.all();
	const result: ManagedRoleRemoval = { removed: 0, failed: [] };

	for (const stored of storedRoles) {
		try {
			const role = await fetchRole(guild, stored.roleId);
			if (!role || !member.roles.cache.has(role.id)) continue;
			await member.roles.remove(role, 'CapyGG: cuenta de Riot desvinculada');
			result.removed++;
		} catch (error) {
			result.failed.push(stored.key);
			logger.warn(`${guild.id}: no pude sacar el rol ${stored.key} (${stored.roleId}) a ${member.id}.`, error);
		}
	}

	return result;
}

/** Aplica las colas elegidas por la persona (y su preferencia de pings de LFG) como roles. */
export async function syncQueuePreferenceRoles(guild: Guild, discordId: string): Promise<void> {
	const preference = await container.prisma.orm.public.PlayerGuildPreference.where({ guildId: guild.id, discordId }).first();
	if (!preference) return;

	// Los roles de cola reciben el ping de /lfg: quien desactivó esos pings no los tiene.
	const notifications = await container.prisma.orm.public.UserNotificationPreference.where({ discordId }).first();
	const pings = notifications?.lfgPings ?? true;

	const desired: Record<string, boolean> = {
		QUEUE_SOLO: pings && preference.playsSolo,
		QUEUE_FLEX: pings && preference.playsFlex,
		QUEUE_NORMALS: pings && preference.playsNormals,
		QUEUE_ARAM: pings && preference.playsAram
	};
	const member = await guild.members.fetch(discordId).catch(() => null);
	if (!member) return;

	for (const [key, shouldHave] of Object.entries(desired)) {
		const stored = await container.prisma.orm.public.GuildRole.where({ guildId: guild.id, key }).first();
		if (!stored) continue;
		const role = await fetchRole(guild, stored.roleId);
		if (!role) continue;
		if (shouldHave && !member.roles.cache.has(role.id)) await member.roles.add(role).catch((error) => logger.warn(`Could not add queue role ${key}.`, error));
		if (!shouldHave && member.roles.cache.has(role.id)) await member.roles.remove(role).catch((error) => logger.warn(`Could not remove queue role ${key}.`, error));
	}
}
