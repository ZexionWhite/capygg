import { container } from '@sapphire/framework';
import { ActionRowBuilder, StringSelectMenuBuilder, type ContainerBuilder } from 'discord.js';
import { INTERACTION_IDS } from '../constants.js';
import { card, divider, text } from '../ui.js';

export const HELP_PAGES = ['start', 'commands', 'roles', 'faq'] as const;
export type HelpPage = (typeof HELP_PAGES)[number];

export function isHelpPage(value: string | undefined): value is HelpPage {
	return HELP_PAGES.some((page) => page === value);
}

const PAGE_LABELS: Record<HelpPage, { label: string; description: string }> = {
	start: { label: 'Empezar', description: 'Qué hace el bot y cómo vincular tu cuenta' },
	commands: { label: 'Comandos', description: 'Todo lo que podés pedirme' },
	roles: { label: 'Roles', description: 'Qué roles hay y cómo se consiguen' },
	faq: { label: 'Dudas frecuentes', description: 'Respuestas rápidas a lo más común' }
};

/** Lo que cambia la ayuda según quién la pide. */
export interface HelpContext {
	linked: { gameName: string; tagLine: string; region: string } | null;
	verifyChannelId: string | null;
	isAdmin: boolean;
}

export async function loadHelpContext(options: { userId: string; guildId: string | null; isAdmin: boolean }): Promise<HelpContext> {
	const [account, guild] = await Promise.all([
		container.prisma.orm.public.RiotAccount.where({ discordId: options.userId }).first(),
		options.guildId ? container.prisma.orm.public.Guild.where({ id: options.guildId }).first() : Promise.resolve(null)
	]);

	return {
		linked: account ? { gameName: account.gameName, tagLine: account.tagLine, region: account.region } : null,
		verifyChannelId: guild?.verifyChannelId ?? null,
		isAdmin: options.isAdmin
	};
}

function startPage(context: HelpContext): string {
	const lines: string[] = [];

	if (context.linked) {
		lines.push(
			'### Ya estás listo',
			`Tu cuenta **${context.linked.gameName}#${context.linked.tagLine}** · ${context.linked.region} está vinculada.`,
			'Mirá tu perfil con `/profile` o fijate cómo venís en `/leaderboard`. En **Comandos** está todo lo que podés hacer.'
		);
	} else {
		const channel = context.verifyChannelId ? `<#${context.verifyChannelId}>` : 'el canal de verificación';
		lines.push(
			'### Para empezar',
			'Todavía no vinculaste tu cuenta. Es rápido:',
			`**1.** Andá a ${channel} y tocá **Verificar mi cuenta**.`,
			'**2.** Ingresá tu Riot ID y tu región.',
			'**3.** Cambiá tu ícono de invocador por el que te mostramos y esperá el mensaje directo (5 a 10 minutos).',
			'-# Nunca te pedimos tu contraseña.'
		);
	}

	if (context.isAdmin) {
		lines.push(
			'',
			'### Para administradores',
			'Para dejar el servidor listo: **1.** `/setup` crea los roles. **2.** `/set-verify-channel` publica el panel de verificación.'
		);
	}

	return lines.join('\n');
}

function commandsPage(context: HelpContext): string {
	const lines = [
		'### Comandos',
		'`/profile` — tu perfil de LoL o el de otro miembro: rango, campeones y últimas partidas.',
		'`/leaderboard` — el ranking del servidor en Solo/Duo, Flex o TFT.',
		'`/nowlive` — quién del servidor está en partida ahora mismo, o la partida completa de un miembro: los 10 jugadores con su línea y su elo, y el promedio de la partida.',
		'`/lfg` — publicá que buscás gente para jugar (Solo/Duo, Flex, Normals, ARAM, Arena o personalizada) y avisá a quienes juegan esa cola.',
		'`/duo` — buscá dúo: lo publico y aviso por mensaje directo a quienes encajan por rango y rol.',
		'`/challenges` — tus desafíos de la semana: cuáles completaste y cuánto te falta.',
		'`/preferences` — elegí qué avisos querés recibir.',
		'`/champion-ranking` — los mejores jugadores de un campeón en este servidor.',
		'`/unlink` — desvincula tu cuenta y te quita los roles.',
		'`/help` — esta guía.'
	];

	if (context.isAdmin) {
		lines.push(
			'',
			'### Para administradores',
			'`/setup` — crea o actualiza los roles del bot.',
			'`/set-verify-channel` — publica el panel de verificación y elige dónde llegan los reportes.',
			'`/set-lfg-channel` — elige el canal donde se publican `/lfg` y `/duo`.',
			'`/set-challenges-channel` — elige los canales de los challenges semanales y del ranking mensual.',
			'`/set-notifications-channel` — elige el canal de avisos: rachas, subidas y bajadas de elo, peaks e hitos.',
			'`/challenges-admin` — activar, pausar, actualizar o regenerar los challenges.',
			'`/force-verify` — vincula una cuenta a un miembro sin pasar por la verificación.',
			'`/force-unlink` — desvincula la cuenta de un miembro.',
			'`/force-otp` — le da el rol OTP a un miembro de forma manual.',
			'`/autoreply` — activa o desactiva mis respuestas automáticas, la IA que contesta cuando me mencionan y si querés que a veces aísle (timeout) a quien me insulte de verdad.',
		'`/ia` — lo que la IA sabe del servidor (notas), tu privacidad y su estado.'
		);
	}

	return lines.join('\n');
}

function rolesPage(): string {
	return [
		'### Roles',
		'**Región y elo:** te los doy al verificarte. El elo sale de tu rango en Solo/Duo.',
		'**Colas:** SoloQ, Flex, Normals y ARAM. Son los roles que reciben el ping de `/lfg`; los elegís al verificarte y los cambiás en `/preferences`.',
		'**Posición:** Top, Jungle, Mid, ADC o Support, según dónde jugás más. Necesito un buen historial de partidas para detectarla.',
		'**OTP y distinciones:** se ganan jugando (por ejemplo ARAM Player, ARAM Mayhem Enjoyer o SoloQ Abuser) y las reviso cada tanto.',
		'-# Si te falta algún rol, avisale a un administrador.'
	].join('\n');
}

function faqPage(): string {
	return [
		'### Dudas frecuentes',
		'**¿Es seguro?**\nSí. Solo te pedimos cambiar tu ícono de invocador, nunca tu contraseña.',
		'',
		'**Pasaron más de 10 minutos y no me llegó nada**\nFijate de tener habilitados los mensajes directos de este servidor. Probá con `/profile` para ver si quedó vinculada y, si no, repetí la verificación.',
		'',
		'**Me equivoqué de cuenta**\nDesvinculala con `/unlink` y verificá de nuevo.',
		'',
		'**Cambié mi Riot ID**\nNo hace falta hacer nada: lo actualizo solo la próxima vez que se consulte tu perfil.',
		'',
		'**Algo no anda bien**\nTocá **Reportar un problema** en el panel de verificación y contanos qué pasó.'
	].join('\n');
}

function pageContent(page: HelpPage, context: HelpContext): string {
	switch (page) {
		case 'start':
			return startPage(context);
		case 'commands':
			return commandsPage(context);
		case 'roles':
			return rolesPage();
		case 'faq':
			return faqPage();
	}
}

/** Guía de ayuda: una sola tarjeta con un selector para cambiar de sección. */
export function buildHelpMessage(page: HelpPage, context: HelpContext): ContainerBuilder {
	const select = new StringSelectMenuBuilder()
		.setCustomId(INTERACTION_IDS.helpPage)
		.setPlaceholder('¿Qué querés saber?')
		.addOptions(
			HELP_PAGES.map((value) => ({
				label: PAGE_LABELS[value].label,
				description: PAGE_LABELS[value].description,
				value,
				default: value === page
			}))
		);

	return card()
		.addTextDisplayComponents(
			text('## CapyGG\nTu cuenta de League of Legends, tus roles y los rankings de la comunidad, todo en el mismo lugar.')
		)
		.addSeparatorComponents(divider())
		.addTextDisplayComponents(text(pageContent(page, context)))
		.addSeparatorComponents(divider())
		.addActionRowComponents(new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(select));
}
