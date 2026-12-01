import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { MessageFlags, type GuildMember } from 'discord.js';
import { ELO_TIERS } from '../lib/constants.js';
import { isEloTier, isRegion } from '../lib/types/index.js';
import { noticeMessage } from '../lib/ui.js';
import { removeManagedPlayerRoles } from '../lib/roles.js';

@ApplyOptions<Command.Options>({
	description: 'Desvincula tu cuenta de League of Legends'
})
export class UnlinkCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			if (!interaction.guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));
			const account = await this.container.prisma.riotAccount.findUnique({ where: { discordId: interaction.user.id } });
			if (!account) return interaction.editReply(noticeMessage('info', 'No tenés ninguna cuenta vinculada. Cuando quieras, hacelo desde el panel de verificación.'));

			await this.container.prisma.$transaction([
				this.container.prisma.riotAccount.delete({ where: { puuid: account.puuid } }),
				this.container.prisma.verificationChallenge.deleteMany({ where: { discordId: interaction.user.id } })
			]);

			const guild = interaction.guild;
			const member = await guild.members.fetch(interaction.user.id);
			const regionRoleRemoved = await this.removeStoredRole(guild, member, account.region);
			await Promise.all(
				Object.keys(ELO_TIERS)
					.filter(isEloTier)
					.map((tier) => this.removeStoredRole(guild, member, tier))
			);
			await removeManagedPlayerRoles(guild, member);
			await this.container.prisma.playerGuildPreference.deleteMany({ where: { guildId: guild.id, discordId: interaction.user.id } });
			const lines = [`Listo, desvinculé **${account.gameName}#${account.tagLine}** y te saqué los roles que te había dado el bot.`];
			if (!regionRoleRemoved) lines.push('-# No pude quitarte el rol de región. Si te quedó, pedile a un administrador que lo saque.');
			lines.push('Para vincular otra cuenta, usá el panel de verificación.');
			return interaction.editReply(noticeMessage('success', lines.join('\n'), 'Cuenta desvinculada'));
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude desvincular tu cuenta. Probá de nuevo en unos minutos.'));
		}
	}

	private async removeStoredRole(
		guild: NonNullable<Command.ChatInputCommandInteraction['guild']>,
		member: GuildMember,
		value: string
	): Promise<boolean> {
		if (!isRegion(value) && !isEloTier(value)) return false;
		const storedRole = await this.container.prisma.guildRole.findUnique({
			where: { guildId_key: { guildId: guild.id, key: value } }
		});
		if (!storedRole) return false;
		try {
			const role = await guild.roles.fetch(storedRole.roleId);
			if (!role) return false;
			await member.roles.remove(role);
			return true;
		} catch (error) {
			this.container.logger.error(error);
			return false;
		}
	}
}