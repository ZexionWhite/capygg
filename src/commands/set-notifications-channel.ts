import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, ChannelType, MessageFlags, PermissionFlagsBits, TextChannel } from 'discord.js';
import { missingChannelPermissions } from '../lib/lfg/channel.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Elige el canal de avisos: rachas, subidas y bajadas de elo, peaks e hitos',
	requiredUserPermissions: PermissionFlagsBits.Administrator
})
export class SetNotificationsChannelCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'canal',
					description: 'Canal donde van a llegar los avisos. Si lo dejás vacío, se desactivan',
					type: ApplicationCommandOptionType.Channel,
					required: false,
					channelTypes: [ChannelType.GuildText]
				}
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const { guild } = interaction;
			if (!guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));

			const channel = interaction.options.getChannel('canal');

			if (!channel) {
				await this.container.prisma.guild.upsert({ where: { id: guild.id }, create: { id: guild.id }, update: { notificationsChannelId: null } });
				return interaction.editReply(noticeMessage('success', 'Listo, no voy a publicar más avisos. Para volver a activarlos, elegí un canal con `/set-notifications-channel`.', 'Avisos desactivados'));
			}

			if (!(channel instanceof TextChannel)) {
				return interaction.editReply(noticeMessage('error', 'Necesito un canal de texto.'));
			}

			const missing = missingChannelPermissions(guild, channel);
			if (missing.length > 0) {
				return interaction.editReply(noticeMessage('error', `Para publicar ahí necesito permiso para ${missing.join(' y ')}.`));
			}

			await this.container.prisma.guild.upsert({
				where: { id: guild.id },
				create: { id: guild.id, notificationsChannelId: channel.id },
				update: { notificationsChannelId: channel.id }
			});

			return interaction.editReply(
				noticeMessage(
					'success',
					`Desde ahora publico en ${channel} cuando alguien arma una racha de victorias o derrotas, sube o baja de elo, llega a un nuevo peak o alcanza un hito (Master, Grandmaster, Challenger, muchos LP).\n-# Reviso cada unos 15 minutos. Los cambios anteriores a este momento no se avisan.`,
					'Canal de avisos configurado'
				)
			);
		} catch (error) {
			this.container.logger.error(error);

			// P2022: la base no tiene la columna nueva, o sea que falta aplicar la migración.
			if ((error as { code?: string }).code === 'P2022') {
				return interaction.editReply(noticeMessage('error', 'Falta aplicar una migración en la base de datos. Quien administre el bot tiene que correr `npx prisma migrate deploy` y reiniciarlo.'));
			}

			return interaction.editReply(noticeMessage('error', 'No pude guardar el canal. Probá de nuevo en un momento.'));
		}
	}
}
