import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MediaGalleryBuilder, MediaGalleryItemBuilder, type ContainerBuilder } from 'discord.js';
import { card, divider, text, unixTime } from '../ui.js';
import { LFG_INTERACTION_IDS, LFG_QUEUES, PREF_INTERACTION_IDS, laneLabel, type LfgQueue } from './constants.js';
import type { LfgStatus } from './render.js';
import { CustomEmoji } from '../custom-emojis.js';

/** Lo mínimo de una búsqueda que necesitan los mensajes. */
export interface LfgMessagePost {
	id: number;
	kind: 'LFG' | 'DUO';
	queue: LfgQueue;
	slots: number;
	hostRole: string | null;
	seekRole: string | null;
	note: string | null;
	status: LfgStatus;
	expiresAt: Date;
}

/** Mensaje público de la búsqueda: texto, la imagen adjunta y los botones. */
export function buildLfgContainer(options: {
	post: LfgMessagePost;
	hostName: string;
	memberIds: readonly string[];
	pingRoleId: string | null;
	attachmentName: string;
}): ContainerBuilder {
	const { post, hostName, memberIds, pingRoleId, attachmentName } = options;
	const queue = LFG_QUEUES[post.queue];
	const open = post.status === 'OPEN';
	const remaining = Math.max(0, post.slots - memberIds.length);

	const lines: string[] = [];
	if (open && pingRoleId) lines.push(`<@&${pingRoleId}>`);

	if (post.kind === 'DUO') {
		const seek = post.seekRole === 'ANY' || !post.seekRole ? 'cualquier rol' : `un **${laneLabel(post.seekRole)}**`;
		lines.push(`**${hostName}** busca dúo en **${queue.short}**${post.hostRole ? `: juega **${laneLabel(post.hostRole)}**` : ''} y busca ${seek}.`);
	} else {
		lines.push(
			open
				? `**${hostName}** busca gente para **${queue.label}**. ${remaining === 1 ? 'Falta **1** jugador.' : `Faltan **${remaining}** jugadores.`}`
				: `**${hostName}** buscaba gente para **${queue.label}**.`
		);
	}

	if (post.note) lines.push(`> ${post.note.replace(/\n+/g, ' ')}`);

	switch (post.status) {
		case 'OPEN':
			lines.push(`-# Cierra <t:${unixTime(post.expiresAt)}:R> · Tocá **Unirme** para sumarte`);
			break;
		case 'FULL':
			lines.push(`**¡Grupo completo!** ${memberIds.map((id) => `<@${id}>`).join(' ')}`);
			break;
		case 'CLOSED':
			lines.push('-# La búsqueda se cerró.');
			break;
		case 'EXPIRED':
			lines.push('-# La búsqueda venció.');
			break;
	}

	const finished = post.status === 'CLOSED' || post.status === 'EXPIRED';

	return card()
		.addTextDisplayComponents(text(lines.join('\n')))
		.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${attachmentName}`)))
		.addActionRowComponents(
			new ActionRowBuilder<ButtonBuilder>().addComponents(
				new ButtonBuilder().setCustomId(`${LFG_INTERACTION_IDS.joinPrefix}${post.id}`).setEmoji(CustomEmoji.join).setStyle(ButtonStyle.Secondary).setDisabled(!open),
				new ButtonBuilder().setCustomId(`${LFG_INTERACTION_IDS.leavePrefix}${post.id}`).setEmoji(CustomEmoji.leave).setStyle(ButtonStyle.Secondary).setDisabled(finished),
				new ButtonBuilder().setCustomId(`${LFG_INTERACTION_IDS.closePrefix}${post.id}`).setEmoji(CustomEmoji.delete).setStyle(ButtonStyle.Secondary).setDisabled(finished)
			)
		);
}

/** Frases para el DM de dúo. Se elige una al azar para que no suene siempre igual. */
const DUO_DM_OPENERS: Array<(vars: { name: string; host: string; guild: string; queue: string }) => string> = [
	({ name, host }) => `**¡Ey ${name}!** ${host} anda buscando dúo y vos pintás como el compañero ideal.`,
	({ name, host }) => `Che ${name}, **${host}** necesita un dúo y por elo y rol encajás perfecto. ¿Te copás?`,
	({ name, host, guild }) => `${name}, alguien de **${guild}** quiere subir de elo con vos: **${host}** busca dúo.`,
	({ host, queue }) => `¡Match! **${host}** quiere jugar ${queue} en dúo y vos sos candidato.`,
	({ host, queue }) => `Se armó el momento: **${host}** busca dúo en ${queue} y vos estás en su radar.`
];

export function buildDuoDmContainer(options: {
	recipientName: string;
	hostName: string;
	hostId: string;
	guildName: string;
	queue: LfgQueue;
	hostRole: string | null;
	seekRole: string;
	postUrl: string | null;
	attachmentName: string;
}): ContainerBuilder {
	const opener = DUO_DM_OPENERS[Math.floor(Math.random() * DUO_DM_OPENERS.length)]!;
	const queue = LFG_QUEUES[options.queue];
	const seek = options.seekRole === 'ANY' ? 'cualquier rol' : laneLabel(options.seekRole);

	const details = [`Busca **${seek}**`, `${queue.short}`];
	if (options.hostRole) details.unshift(`Juega **${laneLabel(options.hostRole)}**`);

	const links = [new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(`https://discord.com/users/${options.hostId}`).setLabel(`Hablarle a ${options.hostName}`.slice(0, 80))];
	if (options.postUrl) links.push(new ButtonBuilder().setStyle(ButtonStyle.Link).setURL(options.postUrl).setLabel('Ver la búsqueda'));

	return card()
		.addTextDisplayComponents(
			text(
				[
					opener({ name: options.recipientName, host: options.hostName, guild: options.guildName, queue: queue.short }),
					`${details.join(' · ')}`
				].join('\n')
			)
		)
		.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${options.attachmentName}`)))
		.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(...links))
		.addSeparatorComponents(divider())
		.addTextDisplayComponents(text('-# Te llegó porque tenés activados los avisos de dúo de CapyGG.'))
		.addActionRowComponents(
			new ActionRowBuilder<ButtonBuilder>().addComponents(
				new ButtonBuilder().setCustomId(PREF_INTERACTION_IDS.duoOff).setLabel('Desactivar avisos de dúo').setStyle(ButtonStyle.Secondary),
				new ButtonBuilder().setCustomId(PREF_INTERACTION_IDS.open).setLabel('Preferencias').setStyle(ButtonStyle.Secondary)
			)
		);
}
