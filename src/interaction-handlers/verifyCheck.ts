import { ApplyOptions } from '@sapphire/decorators';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { ButtonInteraction } from 'discord.js';
import { INTERACTION_IDS, VERIFICATION } from '../lib/constants.js';
import { buildVerificationPendingMessage } from '../lib/embeds/verification.js';
import { noticeMessage, v2 } from '../lib/ui.js';

@ApplyOptions<InteractionHandler.Options>({
	interactionHandlerType: InteractionHandlerTypes.Button
})
export class VerifyCheckHandler extends InteractionHandler {
	public override parse(interaction: ButtonInteraction) {
		if (!interaction.customId.startsWith(INTERACTION_IDS.verifyCheckPrefix)) return this.none();
		const challengeId = Number(interaction.customId.slice(INTERACTION_IDS.verifyCheckPrefix.length));
		return Number.isSafeInteger(challengeId) && challengeId > 0 ? this.some(challengeId) : this.none();
	}

	public override async run(interaction: ButtonInteraction, parsedData: unknown) {
		await interaction.deferUpdate();

		try {
			const challengeId = typeof parsedData === 'number' ? parsedData : NaN;
			const challenge = await this.container.prisma.orm.public.VerificationChallenge.where({ id: challengeId }).first();
			if (!challenge || challenge.discordId !== interaction.user.id || challenge.guildId !== interaction.guildId) {
				return interaction.editReply(
					noticeMessage('error', 'No encontré esta verificación. Si ya la cancelaste o venció, empezá de nuevo desde el panel.')
				);
			}

			const firstCheckAt = challenge.nextCheckAt ?? new Date(Date.now() + VERIFICATION.checkDelayMs);

			// Si ya se tocó el botón antes, solo se vuelve a mostrar el estado actual.
			if (challenge.startedAt) {
				return interaction.editReply(
					v2(buildVerificationPendingMessage(challenge.id, challenge.gameName, challenge.tagLine, challenge.requiredIconId, firstCheckAt))
				);
			}

			if (challenge.expiresAt.getTime() <= Date.now()) {
				const deleted = await this.container.prisma.orm.public.VerificationChallenge.where({ id: challenge.id }).deleteFirst();
				if (!deleted) throw new Error('Verification challenge disappeared before it could be deleted.');
				return interaction.editReply(
					noticeMessage('warning', 'Pasó el tiempo y la verificación venció. Empezá de nuevo desde el panel cuando quieras.', 'Verificación vencida')
				);
			}

			const startedAt = new Date();
			const nextCheckAt = new Date(startedAt.getTime() + VERIFICATION.checkDelayMs);
			const updated = await this.container.prisma.orm.public.VerificationChallenge.where({ id: challenge.id }).updateFirst({ startedAt, nextCheckAt, attempts: 0 });
			if (!updated) throw new Error('Verification challenge disappeared before it could be updated.');

			return interaction.editReply(
				v2(buildVerificationPendingMessage(challenge.id, challenge.gameName, challenge.tagLine, challenge.requiredIconId, nextCheckAt))
			);
		} catch (error) {
			this.container.logger.error(error);
			return interaction.editReply(noticeMessage('error', 'No pude arrancar la revisión. Probá de nuevo en unos minutos.'));
		}
	}
}
