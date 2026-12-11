import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import {
	ApplicationCommandOptionType,
	ChannelType,
	MessageFlags,
	PermissionFlagsBits,
	TextChannel,
	type Guild,
	type GuildMember,
	type Message
} from 'discord.js';
import { buildVerificationPanel } from '../lib/embeds/verification.js';
import { noticeMessage, v2 } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Publica el panel de verificación en un canal',
	requiredUserPermissions: PermissionFlagsBits.Administrator
})
export class SetVerifyChannelCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: 'set-verify-channel',
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'canal',
					description: 'Canal donde se publicará el panel de verificación',
					type: ApplicationCommandOptionType.Channel,
					required: true,
					channelTypes: [ChannelType.GuildText]
				},
				{
					name: 'canal_reportes',
					description: 'Canal donde se recibirán los reportes de errores',
					type: ApplicationCommandOptionType.Channel,
					required: false,
					channelTypes: [ChannelType.GuildText]
				}
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		const guild = interaction.guild;
		const verifyChannel = interaction.options.getChannel('canal', true);
		const reportChannel = interaction.options.getChannel('canal_reportes');

		if (!guild || verifyChannel.type !== ChannelType.GuildText || !(verifyChannel instanceof TextChannel)) {
			return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor y necesita un canal de texto.'));
		}

		if (reportChannel && (reportChannel.type !== ChannelType.GuildText || !(reportChannel instanceof TextChannel))) {
			return interaction.editReply(noticeMessage('error', 'El canal de reportes tiene que ser un canal de texto.'));
		}

		const botMember = guild.members.me;
		if (!botMember) return interaction.editReply(noticeMessage('error', 'No pude encontrarme dentro de este servidor. Probá de nuevo en un momento.'));

		const verifyPermissionError = this.getChannelPermissionError(verifyChannel, botMember);
		if (verifyPermissionError) return interaction.editReply(noticeMessage('error', verifyPermissionError));

		if (reportChannel) {
			const reportPermissionError = this.getChannelPermissionError(reportChannel, botMember);
			if (reportPermissionError) return interaction.editReply(noticeMessage('error', `En el canal de reportes: ${reportPermissionError[0]?.toLowerCase()}${reportPermissionError.slice(1)}`));
		}

		try {
			const existingGuild = await this.container.prisma.guild.findUnique({ where: { id: guild.id } });
			const oldMessage = existingGuild
				? await this.fetchPreviousMessage(guild, existingGuild.verifyChannelId, existingGuild.verifyMessageId)
				: null;
			const panel = v2(buildVerificationPanel());

			let message: Message;
			// Solo se edita el mensaje anterior si ya es Components V2; si era un embed viejo se reemplaza.
			if (oldMessage?.channelId === verifyChannel.id && oldMessage.flags.has(MessageFlags.IsComponentsV2)) {
				message = await oldMessage.edit(panel);
			} else {
				if (oldMessage) {
					try {
						await oldMessage.delete();
					} catch (error) {
						this.container.logger.warn(`Could not delete previous verification message: ${String(error)}`);
					}
				}
				message = await verifyChannel.send(panel);
			}

			await this.container.prisma.guild.upsert({
				where: { id: guild.id },
				create: {
					id: guild.id,
					verifyChannelId: verifyChannel.id,
					verifyMessageId: message.id,
					...(reportChannel ? { reportChannelId: reportChannel.id } : {})
				},
				update: {
					verifyChannelId: verifyChannel.id,
					verifyMessageId: message.id,
					...(reportChannel ? { reportChannelId: reportChannel.id } : {})
				}
			});

			const hasReportChannel = Boolean(reportChannel ?? existingGuild?.reportChannelId);
			const reportLine = reportChannel
				? `\nLos reportes van a llegar a ${reportChannel}.`
				: hasReportChannel
					? ''
					: '\n-# Todavía no elegiste un canal de reportes. Volvé a correr este comando con la opción `canal_reportes` para recibirlos.';
			return interaction.editReply(noticeMessage('success', `Ya está el panel de verificación en ${verifyChannel}.${reportLine}`, 'Panel publicado'));
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude publicar el panel. Revisá mis permisos en el canal y probá de nuevo; si sigue fallando, mirá los logs.'));
		}
	}

	private getChannelPermissionError(channel: TextChannel, botMember: GuildMember): string | null {
		const permissions = channel.permissionsFor(botMember);
		if (!permissions?.has(PermissionFlagsBits.ViewChannel)) return 'Necesito permiso para **ver** ese canal.';
		if (!permissions.has(PermissionFlagsBits.SendMessages)) return 'Necesito permiso para **enviar mensajes** en ese canal.';
		if (!permissions.has(PermissionFlagsBits.EmbedLinks)) return 'Necesito permiso para **insertar enlaces** en ese canal.';
		return null;
	}

	private async fetchPreviousMessage(guild: Guild, channelId: string | null, messageId: string | null): Promise<Message | null> {
		if (!channelId || !messageId) return null;

		try {
			const channel = await guild.channels.fetch(channelId);
			if (!channel || !channel.isTextBased() || channel.isDMBased()) return null;
			return await channel.messages.fetch(messageId);
		} catch (error) {
			this.container.logger.warn(`Could not fetch previous verification message: ${String(error)}`);
			return null;
		}
	}
}