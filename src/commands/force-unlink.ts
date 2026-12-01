import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags, PermissionFlagsBits, type GuildMember } from 'discord.js';
import { ELO_TIERS } from '../lib/constants.js';
import { isEloTier } from '../lib/types/index.js';
import { noticeMessage } from '../lib/ui.js';
import { removeManagedPlayerRoles } from '../lib/roles.js';

@ApplyOptions<Command.Options>({
	description: 'Desvincula la cuenta de LoL de un miembro',
	requiredUserPermissions: PermissionFlagsBits.Administrator
})
export class ForceUnlinkCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'usuario',
					description: 'Miembro cuya cuenta se desvinculará',
					type: ApplicationCommandOptionType.User,
					required: true
				}
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			if (!interaction.guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));
			const user = interaction.options.getUser('usuario', true);
			let member: GuildMember;
			try {
				member = await interaction.guild.members.fetch(user.id);
			} catch (error) {
				this.container.logger.error(error);
				return interaction.editReply(noticeMessage('error', 'No encontré a ese miembro en el servidor.'));
			}
			if (!member) return interaction.editReply(noticeMessage('error', 'Esa persona no está en este servidor.'));

			const account = await this.container.prisma.riotAccount.findUnique({ where: { discordId: user.id } });
			if (!account) return interaction.editReply(noticeMessage('info', 'Ese miembro no tiene ninguna cuenta vinculada.'));

			await this.container.prisma.$transaction([
				this.container.prisma.riotAccount.delete({ where: { puuid: account.puuid } }),
				this.container.prisma.verificationChallenge.deleteMany({ where: { discordId: user.id } })
			]);

			const guild = interaction.guild;
			const roleRemoved = await this.removeStoredRole(guild.id, guild, member, account.region);
			await Promise.all(
				Object.keys(ELO_TIERS)
					.filter(isEloTier)
					.map((tier) => this.removeStoredRole(guild.id, guild, member, tier))
			);
			await removeManagedPlayerRoles(guild, member);
			await this.container.prisma.playerGuildPreference.deleteMany({ where: { guildId: guild.id, discordId: user.id } });

			const lines = [`Listo, desvinculé **${account.gameName}#${account.tagLine}** de ${user} y le saqué los roles del bot.`];
			if (!roleRemoved) lines.push('-# No pude quitarle el rol de región. Revisá mis permisos o sacalo a mano.');
			return interaction.editReply(noticeMessage('success', lines.join('\n'), 'Cuenta desvinculada'));
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude desvincular la cuenta. Revisá mis permisos y probá de nuevo; si sigue fallando, mirá los logs.'));
		}
	}

	private async removeStoredRole(
		guildId: string,
		guild: NonNullable<Command.ChatInputCommandInteraction['guild']>,
		member: GuildMember,
		key: string
	) {
		try {
			const storedRole = await this.container.prisma.guildRole.findUnique({
				where: { guildId_key: { guildId, key } }
			});
			if (!storedRole) return false;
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