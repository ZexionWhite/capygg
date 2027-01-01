import { ApplyOptions } from '@sapphire/decorators';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { ButtonInteraction } from 'discord.js';
import { INTERACTION_IDS } from '../lib/constants.js';
import { noticeMessage } from '../lib/ui.js';

@ApplyOptions<InteractionHandler.Options>({
	interactionHandlerType: InteractionHandlerTypes.Button
})
export class VerifyCancelHandler extends InteractionHandler {
	public override parse(interaction: ButtonInteraction) {
		if (!interaction.customId.startsWith(INTERACTION_IDS.verifyCancelPrefix)) return this.none();
		const challengeId = Number(interaction.customId.slice(INTERACTION_IDS.verifyCancelPrefix.length));
		return Number.isSafeInteger(challengeId) && challengeId > 0 ? this.some(challengeId) : this.none();
	}

	public override async run(interaction: ButtonInteraction, parsedData: unknown) {
		await interaction.deferUpdate();

		try {
			const challengeId = typeof parsedData === 'number' ? parsedData : NaN;
			const challenge = await this.container.prisma.orm.public.VerificationChallenge.where({ id: challengeId }).first();
			if (challenge?.discordId === interaction.user.id) {
				const deleted = await this.container.prisma.orm.public.VerificationChallenge.where({ id: challenge.id }).deleteFirst();
				if (!deleted) throw new Error('Verification challenge disappeared before it could be deleted.');
			}
			return interaction.editReply(
				noticeMessage('info', 'Listo, la cancelé. Cuando quieras volver a intentarlo, tocá **Verificar mi cuenta** en el panel.', 'Verificación cancelada')
			);
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude cancelar la verificación. Probá de nuevo.'));
		}
	}
}
