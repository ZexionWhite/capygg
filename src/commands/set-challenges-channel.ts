import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, ChannelType, MessageFlags, PermissionFlagsBits, TextChannel } from 'discord.js';
import { refreshGuildChallenges } from '../lib/challenges/service.js';
import { missingChannelPermissions } from '../lib/lfg/channel.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Elegí los canales de los challenges semanales y del ranking mensual',
	requiredUserPermissions: PermissionFlagsBits.Administrator
})
export class SetChallengesChannelCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{
					name: 'canal',
					description: 'Canal donde se publican los challenges de la semana y los primeros en completarlos',
					type: ApplicationCommandOptionType.Channel,
					required: true,
					channelTypes: [ChannelType.GuildText]
				},
				{
					name: 'canal_ranking',
					description: 'Canal del ranking mensual (si no lo elegís, va en el mismo canal)',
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
			const channel = interaction.options.getChannel('canal', true);
			const rankingChannel = interaction.options.getChannel('canal_ranking');

			if (!guild || !(channel instanceof TextChannel) || (rankingChannel && !(rankingChannel instanceof TextChannel))) {
				return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor y necesita canales de texto.'));
			}

			for (const target of [channel, rankingChannel]) {
				if (!target) continue;
				const missing = missingChannelPermissions(guild, target);
				if (missing.length > 0) return interaction.editReply(noticeMessage('error', `En ${target} necesito permiso para ${missing.join(' y ')}.`));
			}

			const existing = await this.container.prisma.challengeConfig.findUnique({ where: { guildId: guild.id } });
			const rankingChannelId = rankingChannel?.id ?? null;
			const channelChanged = existing?.channelId !== channel.id;
			const rankingChanged = (existing?.rankingChannelId ?? existing?.channelId) !== (rankingChannelId ?? channel.id);

			// Si cambia un canal, los mensajes viejos quedan donde estaban y se publican mensajes nuevos.
			await this.container.prisma.challengeConfig.upsert({
				where: { guildId: guild.id },
				create: { guildId: guild.id, enabled: true, channelId: channel.id, rankingChannelId },
				update: {
					enabled: true,
					channelId: channel.id,
					rankingChannelId,
					...(channelChanged ? { boardMessageId: null, podiumMessageId: null } : {}),
					...(rankingChanged ? { rankingMessageId: null } : {})
				}
			});

			const summary = await refreshGuildChallenges(guild, { force: true });
			if (!summary) return interaction.editReply(noticeMessage('error', 'No pude publicar los challenges. Revisá mis permisos en los canales y probá de nuevo.'));

			const rankingLine = rankingChannel ? `\nEl ranking mensual va en ${rankingChannel}.` : '\nEl ranking mensual va en el mismo canal.';
			return interaction.editReply(
				noticeMessage('success', `Los challenges de esta semana ya están en ${channel}.${rankingLine}\n-# Se actualizan solos cada 10 minutos. Con \`/challenges-admin\` podés pausarlos o ver el estado.`, 'Challenges publicados')
			);
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude configurar los challenges. Probá de nuevo en un momento.'));
		}
	}
}
