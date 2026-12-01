import { ApplyOptions } from '@sapphire/decorators';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { PermissionFlagsBits, type ButtonInteraction, type Interaction, type StringSelectMenuInteraction } from 'discord.js';
import { INTERACTION_IDS } from '../lib/constants.js';
import { buildHelpMessage, isHelpPage, loadHelpContext, type HelpPage } from '../lib/embeds/help.js';
import { ephemeralNoticeMessage, ephemeralV2, v2 } from '../lib/ui.js';

type HelpAction = { kind: 'open' } | { kind: 'page'; page: HelpPage };

/** Maneja el botón "Ayuda" del panel de verificación y el selector de secciones de `/help`. */
@ApplyOptions<InteractionHandler.Options>({
	interactionHandlerType: InteractionHandlerTypes.MessageComponent
})
export class HelpNavigateHandler extends InteractionHandler {
	public override parse(interaction: Interaction) {
		if (interaction.isButton() && interaction.customId === INTERACTION_IDS.verifyHelp) {
			return this.some<HelpAction>({ kind: 'open' });
		}

		if (interaction.isStringSelectMenu() && interaction.customId === INTERACTION_IDS.helpPage) {
			const page = interaction.values[0];
			return isHelpPage(page) ? this.some<HelpAction>({ kind: 'page', page }) : this.none();
		}

		return this.none();
	}

	public override async run(interaction: ButtonInteraction | StringSelectMenuInteraction, action: HelpAction) {
		try {
			const context = await loadHelpContext({
				userId: interaction.user.id,
				guildId: interaction.guildId,
				isAdmin: interaction.memberPermissions?.has(PermissionFlagsBits.Administrator) ?? false
			});

			if (action.kind === 'open') return await interaction.reply(ephemeralV2(buildHelpMessage('start', context)));
			return await interaction.update(v2(buildHelpMessage(action.page, context)));
		} catch (error) {
			this.container.logger.error(error);
			if (!interaction.replied && !interaction.deferred) {
				return interaction.reply(ephemeralNoticeMessage('error', 'No pude abrir la ayuda. Probá de nuevo en un momento.'));
			}
			return;
		}
	}
}
