import { ApplyOptions } from '@sapphire/decorators';
import { Command } from '@sapphire/framework';
import { AttachmentBuilder, MessageFlags } from 'discord.js';
import { renderPersonalProgress } from '../lib/challenges/service.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<Command.Options>({
	description: 'Mirá tus challenges de la semana: cuáles completaste y cuánto te falta'
})
export class ChallengesCommand extends Command {
	public override registerApplicationCommands(registry: Command.Registry) {
		registry.registerChatInputCommand({ name: this.name, description: this.description });
	}

	public override async chatInputRun(interaction: Command.ChatInputCommandInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			if (!interaction.guild) return interaction.editReply(noticeMessage('error', 'Este comando se usa dentro de un servidor.'));

			const result = await renderPersonalProgress(interaction.guild, interaction.user.id);
			switch (result.kind) {
				case 'disabled':
					return interaction.editReply(noticeMessage('info', 'En este servidor todavía no hay challenges activos. Un administrador puede configurarlos con `/set-challenges-channel`.', 'Sin challenges'));
				case 'not-verified':
					return interaction.editReply(noticeMessage('warning', 'Para participar primero tenés que vincular tu cuenta desde el panel de verificación.', 'Verificá tu cuenta'));
				case 'image':
					return interaction.editReply({ content: '', files: [new AttachmentBuilder(result.image, { name: 'mis-challenges.png', description: 'Tu progreso en los challenges de la semana' })] });
			}
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude armar tu progreso. Probá de nuevo en un momento.'));
		}
	}
}
