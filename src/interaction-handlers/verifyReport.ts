import { ApplyOptions } from '@sapphire/decorators';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { ButtonInteraction, LabelBuilder, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { FORM_FIELD_IDS, INTERACTION_IDS } from '../lib/constants.js';
import { ephemeralNoticeMessage } from '../lib/ui.js';

/** Tipos de problema que se pueden elegir al reportar. El texto elegido es el que ven los administradores. */
const REPORT_CATEGORIES = [
	'No me deja verificar mi cuenta',
	'No me llegó el mensaje directo',
	'Me faltan roles o están mal',
	'El perfil o los rankings fallan',
	'Otra cosa'
] as const;

@ApplyOptions<InteractionHandler.Options>({
	interactionHandlerType: InteractionHandlerTypes.Button
})
export class VerifyReportHandler extends InteractionHandler {
	public override parse(interaction: ButtonInteraction) {
		// Botón del panel del servidor: el ID del servidor sale de la interacción.
		if (interaction.customId === INTERACTION_IDS.verifyReport) {
			return interaction.guildId ? this.some(interaction.guildId) : this.none();
		}

		// Botón enviado por mensaje directo: el ID del servidor viene dentro del customId.
		if (interaction.customId.startsWith(INTERACTION_IDS.verifyReportDmPrefix)) {
			const guildId = interaction.customId.slice(INTERACTION_IDS.verifyReportDmPrefix.length);
			return /^\d+$/.test(guildId) ? this.some(guildId) : this.none();
		}

		return this.none();
	}

	public override async run(interaction: ButtonInteraction, parsedData: unknown) {
		try {
			const guildId = typeof parsedData === 'string' ? parsedData : '';

			const category = new StringSelectMenuBuilder()
				.setCustomId(FORM_FIELD_IDS.category)
				.setPlaceholder('Elegí el que más se parezca')
				.setRequired(true)
				.addOptions(REPORT_CATEGORIES.map((value) => ({ label: value, value })));

			const description = new TextInputBuilder()
				.setCustomId(FORM_FIELD_IDS.description)
				.setPlaceholder('Qué hiciste, qué esperabas que pasara y qué pasó en cambio.')
				.setStyle(TextInputStyle.Paragraph)
				.setRequired(true)
				.setMaxLength(2_000);

			const reference = new TextInputBuilder()
				.setCustomId(FORM_FIELD_IDS.reference)
				.setPlaceholder('Tu Riot ID, el texto de un error, un link a una captura…')
				.setStyle(TextInputStyle.Short)
				.setRequired(false)
				.setMaxLength(200);

			const modal = new ModalBuilder()
				.setCustomId(`${INTERACTION_IDS.verifyReportModalPrefix}${guildId}`)
				.setTitle('Reportar un problema')
				.addLabelComponents(
					new LabelBuilder().setLabel('¿Qué tipo de problema es?').setStringSelectMenuComponent(category),
					new LabelBuilder().setLabel('Contanos qué pasó').setTextInputComponent(description),
					new LabelBuilder().setLabel('Algún dato extra').setDescription('Opcional.').setTextInputComponent(reference)
				);

			return interaction.showModal(modal);
		} catch (error) {
			this.container.logger.error(error);
			if (!interaction.replied && !interaction.deferred) {
				return interaction.reply(ephemeralNoticeMessage('error', 'No pude abrir el formulario. Probá de nuevo en unos segundos.'));
			}
			return;
		}
	}
}
