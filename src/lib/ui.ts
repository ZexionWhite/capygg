import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	ContainerBuilder,
	MessageFlags,
	SectionBuilder,
	SeparatorBuilder,
	SeparatorSpacingSize,
	TextDisplayBuilder,
	ThumbnailBuilder
} from 'discord.js';
import { INTERACTION_IDS } from './constants.js';
import { dataDragonVersion, knownDataDragonVersion } from './ddragon.js';
import { CustomEmoji } from './custom-emojis.js';

export type NoticeKind = 'success' | 'error' | 'warning' | 'info';

/** Ícono sutil al inicio de cada aviso. No hay colores de acento: todas las tarjetas son neutras. */
const NOTICE_ICONS: Record<NoticeKind, string> = {
	success: CustomEmoji.success,
	error: CustomEmoji.error,
	warning: CustomEmoji.warning,
	info: CustomEmoji.info
};

/** Mensaje Components V2 público (para canales y DMs). */
export function v2(...containers: ContainerBuilder[]) {
	return { components: containers, flags: MessageFlags.IsComponentsV2 } as const;
}

/** Mensaje Components V2 efímero. Solo para `reply()` / `followUp()`, no para `editReply()`. */
export function ephemeralV2(...containers: ContainerBuilder[]) {
	return { components: containers, flags: MessageFlags.IsComponentsV2 | MessageFlags.Ephemeral } as const;
}

export function text(content: string): TextDisplayBuilder {
	return new TextDisplayBuilder().setContent(content);
}

/** Línea fina que separa secciones. */
export function divider(): SeparatorBuilder {
	return new SeparatorBuilder().setDivider(true).setSpacing(SeparatorSpacingSize.Small);
}

/** Espacio en blanco sin línea, para dar aire entre bloques. */
export function spacer(): SeparatorBuilder {
	return new SeparatorBuilder().setDivider(false).setSpacing(SeparatorSpacingSize.Small);
}

/** Tarjeta neutra: sin barra de color a un costado. */
export function card(): ContainerBuilder {
	return new ContainerBuilder();
}

export function profileIconUrl(iconId: number): string {
	// Mantiene la versión al día en segundo plano; mientras tanto usa la última conocida.
	void dataDragonVersion();
	return `https://ddragon.leagueoflegends.com/cdn/${knownDataDragonVersion()}/img/profileicon/${iconId}.png`;
}

/** Bloque de texto con una miniatura a la derecha. */
export function textWithThumbnail(content: string, thumbnailUrl: string): SectionBuilder {
	return new SectionBuilder().addTextDisplayComponents(text(content)).setThumbnailAccessory(new ThumbnailBuilder().setURL(thumbnailUrl));
}

export function unixTime(date: Date): number {
	return Math.floor(date.getTime() / 1_000);
}

export function noticeContainer(kind: NoticeKind, content: string, title?: string): ContainerBuilder {
	const icon = NOTICE_ICONS[kind];
	return card().addTextDisplayComponents(text(title ? `**${icon} ${title}**\n${content}` : `${icon} ${content}`));
}

export function noticeMessage(kind: NoticeKind, content: string, title?: string) {
	return v2(noticeContainer(kind, content, title));
}

export function ephemeralNoticeMessage(kind: NoticeKind, content: string, title?: string) {
	return ephemeralV2(noticeContainer(kind, content, title));
}

/** Botón "Reportar un problema" para mensajes enviados por DM (lleva el ID del servidor). */
export function reportButtonRow(guildId: string): ActionRowBuilder<ButtonBuilder> {
	return new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder()
			.setCustomId(`${INTERACTION_IDS.verifyReportDmPrefix}${guildId}`)
			.setLabel('Reportar un problema')
			.setStyle(ButtonStyle.Secondary)
	);
}
