import { ApplyOptions } from '@sapphire/decorators';
import { InteractionHandler, InteractionHandlerTypes } from '@sapphire/framework';
import { MessageFlags, type APIMessageTopLevelComponent, type ButtonInteraction, type Interaction, type StringSelectMenuInteraction } from 'discord.js';
import { buildPreferencesMessage, loadPreferencesView } from '../lib/embeds/preferences.js';
import { PREF_INTERACTION_IDS } from '../lib/lfg/constants.js';
import { getNotificationPreference, setNotificationPreference, syncLfgPingRoles } from '../lib/notifications.js';
import { syncQueuePreferenceRoles } from '../lib/roles.js';
import { ephemeralNoticeMessage, ephemeralV2, v2 } from '../lib/ui.js';

type PreferenceAction = 'toggle-lfg' | 'toggle-duo' | 'queues' | 'open' | 'duo-off';

const ACTION_BY_ID: Record<string, PreferenceAction> = {
	[PREF_INTERACTION_IDS.toggleLfg]: 'toggle-lfg',
	[PREF_INTERACTION_IDS.toggleDuo]: 'toggle-duo',
	[PREF_INTERACTION_IDS.queues]: 'queues',
	[PREF_INTERACTION_IDS.open]: 'open',
	[PREF_INTERACTION_IDS.duoOff]: 'duo-off'
};

/** Botones y selector del menú `/preferences` y del DM de dúo. */
@ApplyOptions<InteractionHandler.Options>({
	interactionHandlerType: InteractionHandlerTypes.MessageComponent
})
export class PreferencesHandler extends InteractionHandler {
	public override parse(interaction: Interaction) {
		if (!interaction.isButton() && !interaction.isStringSelectMenu()) return this.none();
		const action = ACTION_BY_ID[interaction.customId];
		return action ? this.some<PreferenceAction>(action) : this.none();
	}

	public override async run(interaction: ButtonInteraction | StringSelectMenuInteraction, action: PreferenceAction) {
		try {
			const account = await this.container.prisma.riotAccount.findUnique({ where: { discordId: interaction.user.id } });
			if (!account) {
				return await interaction.reply(ephemeralNoticeMessage('info', 'Los avisos son para miembros verificados. Vinculá tu cuenta desde el panel de verificación.', 'Todavía no verificaste tu cuenta'));
			}

			switch (action) {
				case 'open': {
					const view = await loadPreferencesView(interaction.user.id, interaction.guildId);
					return await interaction.reply(ephemeralV2(buildPreferencesMessage(view)));
				}
				case 'duo-off':
					return await this.disableDuoFromDm(interaction as ButtonInteraction);
				case 'toggle-duo': {
					const current = await getNotificationPreference(interaction.user.id);
					await setNotificationPreference(interaction.user.id, { duoDms: !current.duoDms });
					break;
				}
				case 'toggle-lfg': {
					await interaction.deferUpdate();
					const current = await getNotificationPreference(interaction.user.id);
					await setNotificationPreference(interaction.user.id, { lfgPings: !current.lfgPings });
					// Los roles de cola son los que reciben el ping: se sacan o se devuelven en todos los servidores.
					await syncLfgPingRoles(interaction.user.id);
					return await interaction.editReply(v2(buildPreferencesMessage(await loadPreferencesView(interaction.user.id, interaction.guildId))));
				}
				case 'queues': {
					if (!interaction.guild || !interaction.isStringSelectMenu()) break;
					await interaction.deferUpdate();
					const selected = new Set(interaction.values);
					const flags = { playsSolo: selected.has('SOLO'), playsFlex: selected.has('FLEX'), playsNormals: selected.has('NORMALS'), playsAram: selected.has('ARAM') };
					await this.container.prisma.playerGuildPreference.upsert({
						where: { guildId_discordId: { guildId: interaction.guild.id, discordId: interaction.user.id } },
						create: { guildId: interaction.guild.id, discordId: interaction.user.id, ...flags },
						update: flags
					});
					await syncQueuePreferenceRoles(interaction.guild, interaction.user.id);
					return await interaction.editReply(v2(buildPreferencesMessage(await loadPreferencesView(interaction.user.id, interaction.guildId))));
				}
			}

			return await interaction.update(v2(buildPreferencesMessage(await loadPreferencesView(interaction.user.id, interaction.guildId))));
		} catch (error) {
			this.container.logger.error(error);
			if (!interaction.replied && !interaction.deferred) {
				return interaction.reply(ephemeralNoticeMessage('error', 'No pude guardar el cambio. Probá de nuevo en un momento.'));
			}
			return;
		}
	}

	/** Botón "Desactivar avisos de dúo" del DM: apaga los avisos y deja el botón marcado en el mismo mensaje. */
	private async disableDuoFromDm(interaction: ButtonInteraction) {
		await setNotificationPreference(interaction.user.id, { duoDms: false });

		const components = interaction.message.components.map((component) => component.toJSON()) as APIMessageTopLevelComponent[];
		const mark = (node: unknown): void => {
			if (!node || typeof node !== 'object') return;
			const value = node as { custom_id?: string; disabled?: boolean; label?: string; components?: unknown[]; accessory?: unknown };
			if (value.custom_id === PREF_INTERACTION_IDS.duoOff) {
				value.disabled = true;
				value.label = 'Avisos de dúo desactivados';
			}
			value.components?.forEach(mark);
			mark(value.accessory);
		};
		components.forEach(mark);

		return interaction.update({ components, flags: MessageFlags.IsComponentsV2 });
	}
}
