import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { ApplicationCommandOptionType, MessageFlags, PermissionFlagsBits } from 'discord.js';
import { getChallengeStatus, refreshGuildChallenges, regenerateWeek } from '../lib/challenges/service.js';
import { formatDayMonth } from '../lib/challenges/time.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Administrá los challenges semanales: activar, pausar, actualizar o regenerar',
	requiredUserPermissions: PermissionFlagsBits.Administrator
})
export class ChallengesAdminCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({
			name: this.name,
			description: this.description,
			defaultMemberPermissions: PermissionFlagsBits.Administrator,
			options: [
				{ name: 'estado', description: 'Mirá cómo van los challenges de esta semana', type: ApplicationCommandOptionType.Subcommand },
				{ name: 'activar', description: 'Activá los challenges y el ranking en este servidor', type: ApplicationCommandOptionType.Subcommand },
				{ name: 'desactivar', description: 'Pausá los challenges: dejan de actualizarse y de sumar anuncios', type: ApplicationCommandOptionType.Subcommand },
				{ name: 'actualizar', description: 'Recalculá el avance y actualizá las imágenes ahora mismo', type: ApplicationCommandOptionType.Subcommand },
				{ name: 'regenerar', description: 'Cambiá los desafíos de esta semana (solo si nadie completó ninguno)', type: ApplicationCommandOptionType.Subcommand }
			]
		});
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			const { guild } = interaction;
			if (!guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));

			const config = await this.container.prisma.orm.public.ChallengeConfig.where({ guildId: guild.id }).first();
			if (!config?.channelId) {
				return interaction.editReply(noticeMessage('info', 'Todavía no hay challenges configurados. Elegí el canal con `/set-challenges-channel`.', 'Falta configurar el canal'));
			}

			switch (interaction.options.getSubcommand()) {
				case 'estado': {
					const status = await getChallengeStatus(guild);
					if (!status) return interaction.editReply(noticeMessage('error', 'No pude leer el estado de los challenges.'));
					const lines = [
						`**Estado:** ${status.enabled ? 'activos' : 'pausados'}`,
						`**Canal:** <#${status.channelId}>`,
						`**Ranking:** <#${status.rankingChannelId ?? status.channelId}>`,
						`**Semana:** del ${formatDayMonth(status.weekStart)} al ${formatDayMonth(new Date(status.weekEnd.getTime() - 60_000))}`,
						`**Desafíos:** ${status.challenges} · **Completados:** ${status.completions} · **Participantes con avance:** ${status.participants}`
					];
					return interaction.editReply(noticeMessage('info', lines.join('\n'), 'Challenges'));
				}
				case 'activar': {
					const updated = await this.container.prisma.orm.public.ChallengeConfig.where({ guildId: guild.id }).updateFirst({ enabled: true });
					if (!updated) throw new Error('Challenge configuration disappeared before it could be updated.');
					await refreshGuildChallenges(guild, { force: true });
					return interaction.editReply(noticeMessage('success', 'Los challenges vuelven a estar activos y las imágenes ya se actualizaron.', 'Challenges activados'));
				}
				case 'desactivar': {
					const updated = await this.container.prisma.orm.public.ChallengeConfig.where({ guildId: guild.id }).updateFirst({ enabled: false });
					if (!updated) throw new Error('Challenge configuration disappeared before it could be updated.');
					return interaction.editReply(noticeMessage('success', 'Los challenges quedan en pausa: las imágenes no se actualizan y `/challenges` no responde. El avance ya guardado se conserva.', 'Challenges pausados'));
				}
				case 'actualizar': {
					const summary = await refreshGuildChallenges(guild, { force: true });
					if (!summary) return interaction.editReply(noticeMessage('warning', 'Los challenges están pausados. Activalos con `/challenges-admin activar`.'));
					return interaction.editReply(noticeMessage('success', `Listo: ${summary.completions} finalizaciones nuevas y ${summary.updatedMessages} imágenes actualizadas.`, 'Actualizado'));
				}
				case 'regenerar': {
					const result = await regenerateWeek(guild);
					if (result === 'has-completions') {
						return interaction.editReply(noticeMessage('warning', 'Ya hay gente que completó desafíos esta semana, así que no se pueden cambiar sin hacerles trampa.', 'No se puede regenerar'));
					}
					await refreshGuildChallenges(guild, { force: true });
					return interaction.editReply(noticeMessage('success', 'Armé desafíos nuevos para esta semana y actualicé las imágenes.', 'Semana regenerada'));
				}
				default:
					return interaction.editReply(noticeMessage('error', 'No reconozco esa opción.'));
			}
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude completar eso. Probá de nuevo en un momento.'));
		}
	}
}
