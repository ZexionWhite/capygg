import { ApplyOptions } from '@sapphire/decorators';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { AttachmentBuilder, ButtonInteraction, MessageFlags } from 'discord.js';
import { CHALLENGES_BUTTON_ID, renderPersonalProgress } from '../lib/challenges/service.js';
import { noticeMessage } from '../lib/ui.js';

/** Botón "Ver mi progreso" del mensaje de challenges: responde lo mismo que `/challenges`, en privado. */
@ApplyOptions<InteractionHandler.Options>({
	interactionHandlerType: InteractionHandlerTypes.Button
})
export class ChallengesButtonHandler extends InteractionHandler {
	public override parse(interaction: ButtonInteraction) {
		return interaction.customId === CHALLENGES_BUTTON_ID ? this.some() : this.none();
	}

	public override async run(interaction: ButtonInteraction) {
		await interaction.deferReply({ flags: MessageFlags.Ephemeral });

		try {
			if (!interaction.guild) return interaction.editReply(noticeMessage('error', 'Esto solo funciona dentro de un servidor.'));

			const result = await renderPersonalProgress(interaction.guild, interaction.user.id);
			switch (result.kind) {
				case 'disabled':
					return interaction.editReply(noticeMessage('info', 'Los challenges están en pausa en este servidor.', 'Sin challenges'));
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
