import { ApplyOptions } from '@sapphire/decorators';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { ButtonInteraction, CheckboxBuilder, LabelBuilder, MessageFlags, ModalBuilder, StringSelectMenuBuilder, TextInputBuilder, TextInputStyle } from 'discord.js';
import { FORM_FIELD_IDS, INTERACTION_IDS, REGION_NAMES } from '../lib/constants.js';
import { buildAlreadyLinkedMessage, buildVerificationInProgressMessage } from '../lib/embeds/verification.js';
import { applyAccountToGuild, hasRegionRole } from '../lib/player/guild-sync.js';
import { ephemeralNoticeMessage, ephemeralV2, noticeMessage, v2 } from '../lib/ui.js';

@ApplyOptions<InteractionHandler.Options>({
	interactionHandlerType: InteractionHandlerTypes.Button
})
export class VerifyStartHandler extends InteractionHandler {
	public override parse(interaction: ButtonInteraction) {
		return interaction.customId === INTERACTION_IDS.verifyStart ? this.some() : this.none();
	}

	public override async run(interaction: ButtonInteraction) {
		try {
			const account = await this.container.prisma.orm.public.RiotAccount.where({ discordId: interaction.user.id }).first();
			if (account) {
				const { guild } = interaction;
				if (!guild) return interaction.reply(ephemeralV2(buildAlreadyLinkedMessage(account.gameName, account.tagLine, account.region)));

				// La cuenta es global: si la verificó en otro servidor, acá solo hace falta darle sus roles.
				await interaction.deferReply({ flags: MessageFlags.Ephemeral });
				let rolesApplied = false;
				try {
					const member = await guild.members.fetch(interaction.user.id);
					if (!(await hasRegionRole(guild, member, account.region))) {
						rolesApplied = (await applyAccountToGuild(guild, member, account)).regionRole;
					}
				} catch (error) {
					this.container.logger.warn(`No pude darle sus roles a ${interaction.user.id} en ${guild.id}.`, error);
				}
				return interaction.editReply(v2(buildAlreadyLinkedMessage(account.gameName, account.tagLine, account.region, { rolesApplied })));
			}

			const inProgress = await this.container.prisma.orm.public.VerificationChallenge.where({ discordId: interaction.user.id }).where((challenge) => challenge.startedAt.isNotNull()).first();
			if (inProgress) return interaction.reply(ephemeralV2(buildVerificationInProgressMessage(inProgress.id)));

			const riotId = new TextInputBuilder()
				.setCustomId(FORM_FIELD_IDS.riotId)
				.setPlaceholder('Capybara#LAS')
				.setStyle(TextInputStyle.Short)
				.setRequired(true)
				.setMaxLength(22);

			const region = new StringSelectMenuBuilder()
				.setCustomId(FORM_FIELD_IDS.region)
				.setPlaceholder('Elegí tu región')
				.setRequired(true)
				.addOptions(Object.entries(REGION_NAMES).map(([value, name]) => ({ label: value, description: name, value })));

			const queues = new StringSelectMenuBuilder()
				.setCustomId(FORM_FIELD_IDS.queues)
				.setPlaceholder('Elegí las que quieras')
				.setRequired(false)
				.setMinValues(0)
				.setMaxValues(4)
				.addOptions(
					{ label: 'SoloQ', value: 'SOLO' },
					{ label: 'Flex', value: 'FLEX' },
					{ label: 'Normals', value: 'NORMALS' },
					{ label: 'ARAM (incluye Mayhem)', value: 'ARAM' }
				);

			// Viene tildado: los avisos están activados por defecto y se pueden cambiar después con /preferences.
			const notifications = new CheckboxBuilder().setCustomId(FORM_FIELD_IDS.notifications).setDefault(true);

			const modal = new ModalBuilder()
				.setCustomId(INTERACTION_IDS.verifyAccountModal)
				.setTitle('Vinculá tu cuenta de Riot')
				.addLabelComponents(
					new LabelBuilder()
						.setLabel('Tu Riot ID')
						.setDescription('Nombre y tag separados por #. Lo ves en tu perfil del cliente.')
						.setTextInputComponent(riotId),
					new LabelBuilder().setLabel('Tu región').setDescription('La región donde jugás.').setStringSelectMenuComponent(region),
					new LabelBuilder()
						.setLabel('¿Qué cola(s) jugás?')
						.setDescription('Opcional. Con esto te damos tus roles de cola.')
						.setStringSelectMenuComponent(queues),
					new LabelBuilder()
						.setLabel('Avisos del bot')
						.setDescription('Te aviso cuando alguien busque partida o dúo. Podés cambiarlo con /preferences.')
						.setCheckboxComponent(notifications)
				);

			return interaction.showModal(modal);
		} catch (error) {
			this.container.logger.error(error);
			if (!interaction.replied && !interaction.deferred) {
				return interaction.reply(ephemeralNoticeMessage('error', 'No pude abrir la verificación. Probá de nuevo en unos segundos.'));
			}
			if (interaction.deferred && !interaction.replied) {
				return interaction.editReply(noticeMessage('error', 'No pude abrir la verificación. Probá de nuevo en unos segundos.'));
			}
			return;
		}
	}
}
