import { container } from '@sapphire/framework';
import { DiscordAPIError, RESTJSONErrorCodes, type GuildMember } from 'discord.js';
import type { RiotAccount } from '../../generated/prisma/client.js';
import { createLogger } from '../logger.js';
import { removeManagedPlayerRoles } from '../roles.js';

const logger = createLogger('unlink');

export interface UnlinkFailure {
	guildId: string;
	guildName: string;
	/** `member`: no se pudo consultar a la persona. `roles`: faltaron roles por sacar. */
	reason: 'member' | 'roles';
	roles: string[];
}

export interface UnlinkResult {
	account: RiotAccount;
	/** Servidores donde está el bot y también la persona. */
	guilds: number;
	rolesRemoved: number;
	failures: UnlinkFailure[];
}

/**
 * Desvincula una cuenta de Riot y limpia lo que el bot le dio a la persona en TODOS los servidores donde coinciden.
 * La cuenta es global (una por persona), así que los roles también se sacan en todos lados, no solo donde se corrió el comando.
 *
 * Los roles se sacan antes de borrar la cuenta: si algo falla a mitad de camino la cuenta sigue vinculada y se puede reintentar,
 * en vez de quedar roles huérfanos que la automatización ya no va a revisar.
 */
export async function unlinkAccount(account: RiotAccount): Promise<UnlinkResult> {
	const result: UnlinkResult = { account, guilds: 0, rolesRemoved: 0, failures: [] };

	for (const guild of container.client.guilds.cache.values()) {
		let member: GuildMember | null = guild.members.cache.get(account.discordId) ?? null;

		if (!member) {
			try {
				member = await guild.members.fetch(account.discordId);
			} catch (error) {
				// "Unknown Member": la persona no está en ese servidor, no hay nada que limpiar.
				if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) continue;
				logger.warn(`${guild.id}: no pude consultar a ${account.discordId}.`, error);
				result.failures.push({ guildId: guild.id, guildName: guild.name, reason: 'member', roles: [] });
				continue;
			}
		}

		result.guilds++;

		try {
			const removal = await removeManagedPlayerRoles(guild, member);
			result.rolesRemoved += removal.removed;
			if (removal.failed.length > 0) {
				result.failures.push({ guildId: guild.id, guildName: guild.name, reason: 'roles', roles: removal.failed });
			}
		} catch (error) {
			logger.warn(`${guild.id}: falló la limpieza de roles de ${account.discordId}.`, error);
			result.failures.push({ guildId: guild.id, guildName: guild.name, reason: 'roles', roles: [] });
		}
	}

	await container.prisma.$transaction([
		container.prisma.riotAccount.deleteMany({ where: { puuid: account.puuid } }),
		container.prisma.verificationChallenge.deleteMany({ where: { discordId: account.discordId } }),
		container.prisma.playerGuildPreference.deleteMany({ where: { discordId: account.discordId } })
	]);

	return result;
}

/** Texto corto con los servidores donde no se pudieron sacar todos los roles. */
export function describeUnlinkFailures(failures: readonly UnlinkFailure[]): string | null {
	if (failures.length === 0) return null;
	return failures.map((failure) => `**${failure.guildName}**`).join(', ');
}
