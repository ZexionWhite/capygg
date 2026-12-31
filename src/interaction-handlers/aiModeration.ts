import { ApplyOptions } from '@sapphire/decorators';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { MessageFlags, type ButtonInteraction } from 'discord.js';
import { cancelModeration, executeModeration, MODERATION_PREFIX, pendingModeration } from '../lib/ai/moderation.js';
import { generateModerationStatusReply } from '../lib/ai/service.js';
import { isBotOwner } from '../lib/owner.js';

/** Botones Confirmar y Cancelar de las acciones de moderación que propone la IA. Solo el dueño del bot puede usarlos. */
@ApplyOptions<InteractionHandler.Options>({ interactionHandlerType: InteractionHandlerTypes.Button })
export class AiModerationHandler extends InteractionHandler {
	public override parse(interaction: ButtonInteraction) {
		const [prefix, action, id] = interaction.customId.split(':');
		return prefix === MODERATION_PREFIX && (action === 'confirm' || action === 'cancel') && id ? this.some({ action, id }) : this.none();
	}

	public override async run(interaction: ButtonInteraction, { action, id }: { action: 'confirm' | 'cancel'; id: string }) {
		if (!(await isBotOwner(interaction.user.id))) {
			return interaction.reply({ content: 'Solo el dueño del bot puede usar estos botones.', flags: MessageFlags.Ephemeral });
		}

		const { guild } = interaction;
		if (!guild || !pendingModeration(id)) return interaction.update({ content: 'Esa acción venció o ya se resolvió.', components: [] });

		if (action === 'cancel') {
			cancelModeration(id);
			return interaction.update({ content: 'Cancelado: no se hizo nada.', components: [] });
		}

		await interaction.deferUpdate();
		const result = await executeModeration(id, interaction.user.id, guild);
		const reply = await generateModerationStatusReply({
			guildName: guild.name,
			stage: result.ok ? 'completed' : 'failed',
			statusText: result.text
		});
		return interaction.message.edit({ content: `${result.ok ? '✅' : '❌'} ${reply ?? result.text}`, components: [] });
	}
}
