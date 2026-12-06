import type { ContainerBuilder, User } from 'discord.js';
import { card, divider, text, unixTime } from '../ui.js';
import { CustomEmoji } from '../custom-emojis.js';

export function buildErrorReportMessage(
	user: User,
	category: string,
	description: string,
	reference: string | null,
	createdAt: Date
): ContainerBuilder {
	const quotedDescription = description
		.slice(0, 2_000)
		.split('\n')
		.map((line) => `> ${line}`)
		.join('\n');

	const details = [`**De:** <@${user.id}> (${user.username} · \`${user.id}\`)`, `**Tipo:** ${category.slice(0, 100)}`];
	if (reference) details.push(`**Dato extra:** ${reference.slice(0, 200)}`);

	return card()
		.addTextDisplayComponents(text(`## ${CustomEmoji.bug} Nuevo reporte`), text(details.join('\n')))
		.addSeparatorComponents(divider())
		.addTextDisplayComponents(text(`**Qué pasó**\n${quotedDescription}`), text(`-# Enviado <t:${unixTime(createdAt)}:F>`));
}
