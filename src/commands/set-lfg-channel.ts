import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, ChannelType, MessageFlags, PermissionFlagsBits, TextChannel } from 'discord.js';
import { missingChannelPermissions } from '../lib/lfg/channel.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Elige el canal donde se publican /lfg y /duo',
	requiredUserPermissions: PermissionFlagsBits.Administrator
})
export class SetLfgChannelCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'canal',
					description: 'Canal donde van a aparecer las búsquedas de partida y de dúo',
					type: ApplicationCommandOptionType.Channel,
					required: true,
					channelTypes: [ChannelType.GuildText]
				}
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const guild = interaction.guild;
			const channel = interaction.options.getChannel('canal', true);
			if (!guild || !(channel instanceof TextChannel)) {
				return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor y necesita un canal de texto.'));
			}

			const missing = missingChannelPermissions(guild, channel);
			if (missing.length > 0) {
				return interaction.editReply(noticeMessage('error', `Para publicar ahí necesito permiso para ${missing.join(' y ')}.`));
			}

			await this.container.prisma.guild.upsert({
				where: { id: guild.id },
				create: { id: guild.id, lfgChannelId: channel.id },
				update: { lfgChannelId: channel.id }
			});

			return interaction.editReply(
				noticeMessage('success', `Desde ahora las búsquedas de \`/lfg\` y \`/duo\` se publican en ${channel}.`, 'Canal de búsquedas configurado')
			);
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude guardar el canal. Probá de nuevo en un momento.'));
		}
	}
}
