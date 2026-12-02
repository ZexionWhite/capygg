import { container } from '@sapphire/framework';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, SectionBuilder, StringSelectMenuBuilder, type ContainerBuilder } from 'discord.js';
import { PREF_INTERACTION_IDS } from '../lfg/constants.js';
import { getNotificationPreference, type NotificationPreference } from '../notifications.js';
import { card, divider, text } from '../ui.js';

export interface QueuePreference {
	playsSolo: boolean;
	playsFlex: boolean;
	playsNormals: boolean;
	playsAram: boolean;
}

export interface PreferencesView {
	notifications: NotificationPreference;
	/** Solo se muestra dentro de un servidor, porque las colas son por servidor. */
	queues: QueuePreference | null;
}

export async function loadPreferencesView(userId: string, guildId: string | null): Promise<PreferencesView> {
	const [notifications, queues] = await Promise.all([
		getNotificationPreference(userId),
		guildId ? container.prisma.playerGuildPreference.findUnique({ where: { guildId_discordId: { guildId, discordId: userId } } }) : Promise.resolve(null)
	]);

	return {
		notifications,
		queues: guildId ? { playsSolo: queues?.playsSolo ?? false, playsFlex: queues?.playsFlex ?? false, playsNormals: queues?.playsNormals ?? false, playsAram: queues?.playsAram ?? false } : null
	};
}

/** Botón que hace de interruptor: verde cuando está activado y gris cuando no. */
function toggleButton(customId: string, enabled: boolean): ButtonBuilder {
	return new ButtonBuilder()
		.setCustomId(customId)
		.setLabel(enabled ? 'Activado' : 'Desactivado')
		.setStyle(enabled ? ButtonStyle.Success : ButtonStyle.Secondary);
}

function setting(title: string, description: string, button: ButtonBuilder): SectionBuilder {
	return new SectionBuilder().addTextDisplayComponents(text(`**${title}**\n${description}`)).setButtonAccessory(button);
}

/** Menú de preferencias: cada función con su botón al lado, todo dentro de una misma tarjeta. */
export function buildPreferencesMessage(view: PreferencesView): ContainerBuilder {
	const { notifications, queues } = view;

	const result = card()
		.addTextDisplayComponents(text('## Tus preferencias\nElegí qué avisos querés recibir de CapyGG. Podés cambiarlo cuando quieras.'))
		.addSeparatorComponents(divider())
		.addSectionComponents(
			setting('Pings de búsqueda de partida', 'Te llega el ping de tus colas cuando alguien usa `/lfg`.', toggleButton(PREF_INTERACTION_IDS.toggleLfg, notifications.lfgPings))
		)
		.addSeparatorComponents(divider())
		.addSectionComponents(
			setting('Avisos de dúo por mensaje directo', 'Te escribo cuando alguien busca dúo y encajás por rango y rol.', toggleButton(PREF_INTERACTION_IDS.toggleDuo, notifications.duoDms))
		);

	if (queues) {
		const select = new StringSelectMenuBuilder()
			.setCustomId(PREF_INTERACTION_IDS.queues)
			.setPlaceholder('Elegí las colas que jugás')
			.setMinValues(0)
			.setMaxValues(4)
			.addOptions(
				{ label: 'SoloQ', value: 'SOLO', default: queues.playsSolo },
				{ label: 'Flex', value: 'FLEX', default: queues.playsFlex },
				{ label: 'Normals', value: 'NORMALS', default: queues.playsNormals },
				{ label: 'ARAM (incluye Mayhem)', value: 'ARAM', default: queues.playsAram }
			);

		result
			.addSeparatorComponents(divider())
			.addTextDisplayComponents(
				text(
					[
						'**Mis colas**',
						notifications.lfgPings ? 'Con estas colas recibís tus roles y los pings de `/lfg`.' : 'Con los pings desactivados no se te asignan los roles de cola, pero tu elección queda guardada.'
					].join('\n')
				)
			)
			.addActionRowComponents(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
	}

	return result.addSeparatorComponents(divider()).addTextDisplayComponents(text('-# El mensaje que te llega al verificar tu cuenta no se puede desactivar.'));
}
