import { ActionRowBuilder, ButtonBuilder, ButtonStyle, MediaGalleryBuilder, MediaGalleryItemBuilder, type ContainerBuilder } from 'discord.js';
import { INTERACTION_IDS } from '../constants.js';
import { PREF_INTERACTION_IDS } from '../lfg/constants.js';
import { card, divider, profileIconUrl, reportButtonRow, text, textWithThumbnail, unixTime } from '../ui.js';
import { CustomEmoji } from '../custom-emojis.js';

/** Panel permanente que se publica en el canal de verificación. */
export function buildVerificationPanel(): ContainerBuilder {
	return card()
		.addTextDisplayComponents(
			text(
				[
					'## Vinculá tu cuenta de League of Legends',
					'Conectá tu cuenta de Riot y accedé a todo lo de la comunidad: tus roles de región y elo, tu perfil con `/profile` y los rankings del servidor.'
				].join('\n')
			)
		)
		.addSeparatorComponents(divider())
		.addTextDisplayComponents(
			text(
				[
					'**Cómo funciona**',
					'**1.** Tocá **Verificar mi cuenta** e ingresá tu Riot ID y tu región.',
					'**2.** Cambiá tu ícono de invocador por el que te mostramos. Es temporal.',
					'**3.** Esperá unos minutos: te avisamos por mensaje directo cuando esté lista.'
				].join('\n')
			)
		)
		.addSeparatorComponents(divider())
		.addTextDisplayComponents(text('-# Nunca te pedimos tu contraseña. Cuando termines, podés volver a tu ícono de siempre.'))
		.addActionRowComponents(
			new ActionRowBuilder<ButtonBuilder>().addComponents(
				new ButtonBuilder().setCustomId(INTERACTION_IDS.verifyStart).setLabel('Verificar mi cuenta').setStyle(ButtonStyle.Primary),
				new ButtonBuilder().setCustomId(INTERACTION_IDS.verifyHelp).setLabel('Ayuda').setStyle(ButtonStyle.Secondary),
				new ButtonBuilder().setCustomId(INTERACTION_IDS.verifyReport).setLabel('Reportar un problema').setStyle(ButtonStyle.Secondary)
			)
		);
}

export function buildAlreadyLinkedMessage(gameName: string, tagLine: string, region: string, options: { rolesApplied?: boolean } = {}): ContainerBuilder {
	const lines = ['## Tu cuenta ya está vinculada', `**${gameName}#${tagLine}** · ${region}`];
	if (options.rolesApplied) lines.push('Te di tus roles en este servidor. Elegí tus colas con `/preferences`.');
	lines.push('-# Si querés usar otra cuenta, primero desvinculá esta con `/unlink` y después verificá de nuevo.');
	return card().addTextDisplayComponents(text(lines.join('\n')));
}

/** Se muestra cuando la persona ya tiene una verificación corriendo. Permite cancelarla desde ahí mismo. */
export function buildVerificationInProgressMessage(challengeId: number): ContainerBuilder {
	return card()
		.addTextDisplayComponents(
			text(
				[
					'## Ya estamos verificando tu cuenta',
					'Te avisamos por mensaje directo apenas termine. Si te equivocaste de cuenta o querés empezar de nuevo, podés cancelarla desde acá.'
				].join('\n')
			)
		)
		.addActionRowComponents(
			new ActionRowBuilder<ButtonBuilder>().addComponents(
				new ButtonBuilder()
					.setCustomId(`${INTERACTION_IDS.verifyCancelPrefix}${challengeId}`)
					.setLabel('Cancelar verificación')
					.setStyle(ButtonStyle.Secondary)
			)
		);
}

/** Primer paso: el usuario debe cambiar su icono de perfil. */
export function buildChallengeMessage(challengeId: number, gameName: string, tagLine: string, iconId: number, expiresAt: Date): ContainerBuilder {
	return card()
		.addSectionComponents(
			textWithThumbnail(
				['## Un último paso', 'Cambiá tu ícono de invocador por el de la imagen. Cuando lo tengas puesto, tocá **Ya lo cambié**.'].join('\n'),
				profileIconUrl(iconId)
			)
		)
		.addSeparatorComponents(divider())
		.addTextDisplayComponents(
			text(
				[
					`**Cuenta:** ${gameName}#${tagLine}`,
					`-# Podés cambiarlo desde tu perfil en el cliente de LoL. Esta verificación vence <t:${unixTime(expiresAt)}:R> · Ícono n.º ${iconId}`
				].join('\n')
			)
		)
		.addActionRowComponents(
			new ActionRowBuilder<ButtonBuilder>().addComponents(
				new ButtonBuilder().setCustomId(`${INTERACTION_IDS.verifyCheckPrefix}${challengeId}`).setLabel('Ya lo cambié').setStyle(ButtonStyle.Success),
				new ButtonBuilder().setCustomId(`${INTERACTION_IDS.verifyCancelPrefix}${challengeId}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
			)
		);
}

/** Segundo paso: el mensaje del desafío se edita y avisa que la comprobación tarda de 5 a 10 minutos. */
export function buildVerificationPendingMessage(
	challengeId: number,
	gameName: string,
	tagLine: string,
	iconId: number,
	firstCheckAt: Date
): ContainerBuilder {
	return card()
		.addSectionComponents(
			textWithThumbnail(
				[
					'## Verificando tu cuenta',
					'Riot tarda un rato en reflejar el cambio de ícono, así que esto demora **entre 5 y 10 minutos**. Te avisamos por mensaje directo apenas termine: podés cerrar esto y seguir con lo tuyo.'
				].join('\n'),
				profileIconUrl(iconId)
			)
		)
		.addSeparatorComponents(divider())
		.addTextDisplayComponents(
			text(
				[
					`**Cuenta:** ${gameName}#${tagLine}`,
					`**Primera revisión:** <t:${unixTime(firstCheckAt)}:R>`,
					'-# Dejá el ícono puesto hasta que te llegue el aviso y fijate de tener habilitados los mensajes directos de este servidor.'
				].join('\n')
			)
		)
		.addActionRowComponents(
			new ActionRowBuilder<ButtonBuilder>().addComponents(
				new ButtonBuilder()
					.setCustomId(`${INTERACTION_IDS.verifyCancelPrefix}${challengeId}`)
					.setLabel('Cancelar verificación')
					.setStyle(ButtonStyle.Secondary)
			)
		);
}

/** Mensaje directo que se envía cuando la cuenta quedó vinculada. */
export function buildVerificationSuccessMessage(options: {
	guildId: string;
	guildName: string;
	gameName: string;
	tagLine: string;
	region: string;
	iconId: number;
	summonerLevel: number;
	roleAssigned: boolean;
	eloRole: { tier: string; assigned: boolean } | null;
}): ContainerBuilder {
	const regionLine = options.roleAssigned ? `${CustomEmoji.success} Región: **${options.region}**` : `${CustomEmoji.warning} Región: **${options.region}** (no pude asignarte el rol)`;
	const eloLine = options.eloRole
		? options.eloRole.assigned
			? `${CustomEmoji.success} Elo: **${options.eloRole.tier}**`
			: `${CustomEmoji.warning} Elo: **${options.eloRole.tier}** (no pude asignarte el rol)`
		: '▫️ Elo: todavía no tenés rango en Solo/Duo';

	const result = card()
		.addSectionComponents(
			textWithThumbnail(
				[
					`## ¡Listo, ${options.gameName}! Tu cuenta está verificada`,
					`Ya sos parte de **${options.guildName}**. Podés volver a tu ícono de siempre.`
				].join('\n'),
				profileIconUrl(options.iconId)
			)
		)
		.addSeparatorComponents(divider())
		.addTextDisplayComponents(
			text(
				[
					`**Cuenta:** ${options.gameName}#${options.tagLine} · Nivel ${options.summonerLevel}`,
					'',
					'**Tus roles**',
					regionLine,
					eloLine
				].join('\n')
			)
		);

	const hasRoleProblem = !options.roleAssigned || (options.eloRole !== null && !options.eloRole.assigned);
	if (hasRoleProblem) {
		result.addTextDisplayComponents(
			text('-# Si te falta algún rol, avisale a un administrador: tiene que correr `/setup` y revisar que mi rol esté por encima de los de región y elo.')
		);
	}

	return result
		.addSeparatorComponents(divider())
		.addTextDisplayComponents(
			text('**Qué podés hacer ahora**\n`/profile` te muestra tu perfil · `/leaderboard` el ranking del servidor · `/help` te explica todo lo demás')
		)
		.addActionRowComponents(reportButtonRow(options.guildId));
}

/** Mensaje directo que se envía cuando no se pudo confirmar el cambio de icono. */
export function buildVerificationFailedMessage(guildId: string, guildName: string, reason: string): ContainerBuilder {
	return card()
		.addTextDisplayComponents(
			text(['## No pudimos verificar tu cuenta', reason].join('\n')),
			text(`-# Podés volver a intentarlo cuando quieras desde el panel de verificación de **${guildName}**.`)
		)
		.addSeparatorComponents(divider())
		.addActionRowComponents(reportButtonRow(guildId));
}

/**
 * Mensaje directo de cuenta verificada con la tarjeta del jugador. Es el único DM del bot que no se puede
 * desactivar: confirma el resultado de algo que la persona acaba de pedir.
 */
export function buildVerificationSuccessCardMessage(options: {
	guildId: string;
	guildName: string;
	gameName: string;
	region: string;
	roleAssigned: boolean;
	eloRole: { tier: string; assigned: boolean } | null;
	attachmentName: string;
}): ContainerBuilder {
	const regionLine = options.roleAssigned ? `${CustomEmoji.success} Región: **${options.region}**` : `${CustomEmoji.warning} Región: **${options.region}** (no pude asignarte el rol)`;
	const eloLine = options.eloRole
		? options.eloRole.assigned
			? `${CustomEmoji.success} Elo: **${options.eloRole.tier}**`
			: `${CustomEmoji.warning} Elo: **${options.eloRole.tier}** (no pude asignarte el rol)`
		: '▫️ Elo: todavía no tenés rango en Solo/Duo';

	const result = card()
		.addTextDisplayComponents(text([`## ¡Listo, ${options.gameName}! Tu cuenta está verificada`, `Ya sos parte de **${options.guildName}**. Podés volver a tu ícono de siempre.`].join('\n')))
		.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${options.attachmentName}`)))
		.addTextDisplayComponents(text(['**Tus roles**', regionLine, eloLine].join('\n')));

	if (!options.roleAssigned || (options.eloRole !== null && !options.eloRole.assigned)) {
		result.addTextDisplayComponents(text('-# Si te falta algún rol, avisale a un administrador: tiene que correr `/setup` y revisar que mi rol esté por encima de los de región y elo.'));
	}

	return result
		.addSeparatorComponents(divider())
		.addTextDisplayComponents(text('**Qué podés hacer ahora**\n`/profile` te muestra tu perfil · `/lfg` y `/duo` te ayudan a armar grupo · `/help` te explica todo lo demás\n-# Te voy a avisar cuando alguien busque partida o dúo. Podés cambiarlo cuando quieras con el botón de abajo.'))
		.addActionRowComponents(
			new ActionRowBuilder<ButtonBuilder>().addComponents(
				new ButtonBuilder().setCustomId(PREF_INTERACTION_IDS.open).setLabel('Preferencias de avisos').setStyle(ButtonStyle.Secondary),
				new ButtonBuilder().setCustomId(`${INTERACTION_IDS.verifyReportDmPrefix}${options.guildId}`).setLabel('Reportar un problema').setStyle(ButtonStyle.Secondary)
			)
		);
}
