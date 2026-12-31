import { randomUUID } from 'node:crypto';
import { container } from '@sapphire/framework';
import {
	ActionRowBuilder,
	ButtonBuilder,
	ButtonStyle,
	DiscordAPIError,
	PermissionFlagsBits,
	RESTJSONErrorCodes,
	type Guild,
	type GuildMember,
	type GuildTextBasedChannel,
	type Message,
	type Role
} from 'discord.js';
import { getOwnerIds } from '../owner.js';
import type { MemberRef } from './identity.js';
import { normalizeText } from './lol-data.js';

/**
 * Moderación pedida por el dueño. La IA nunca ejecuta nada por su cuenta: solo puede PROPONER una acción, y la herramienta
 * existe únicamente cuando quien escribe es el dueño del bot (decidido por ID de Discord en el código, no por lo que alguien
 * diga). La propuesta se publica con botones y se ejecuta recién cuando el dueño confirma. Queda registrada en la base.
 */
export type ModerationAction = 'timeout' | 'quitar_timeout' | 'kick' | 'ban' | 'dar_rol' | 'quitar_rol' | 'borrar_mensajes' | 'desconectar_voz';

export const MODERATION_ACTIONS: readonly ModerationAction[] = [
	'timeout',
	'quitar_timeout',
	'kick',
	'ban',
	'dar_rol',
	'quitar_rol',
	'borrar_mensajes',
	'desconectar_voz'
];
const MAX_TIMEOUT_MINUTES = 28 * 24 * 60;
const DEFAULT_TIMEOUT_MINUTES = 10;
const PENDING_TTL_MS = 3 * 60_000;
const MAX_DELETE_MESSAGES = 100;
const MAX_MODERATION_TARGETS = 10;
const MAX_MODERATION_ROLES = 5;
const MAX_HISTORY_SCAN_MESSAGES = 10_000;
const DELETE_HISTORY_WINDOW_MS = 14 * 24 * 60 * 60_000;
export const MODERATION_PREFIX = 'aimod';

interface PendingMessage {
	channelId: string;
	messageId: string;
	targetId: string;
}

export interface ModerationTarget {
	id: string;
	name: string;
}

export interface PendingAction {
	id: string;
	guildId: string;
	channelId: string;
	executorId: string;
	targets: ModerationTarget[];
	action: ModerationAction;
	minutes: number | null;
	roles: Array<{ id: string; name: string }>;
	messageIds: PendingMessage[];
	deleteScope: 'canal' | 'servidor' | null;
	reason: string | null;
	expiresAt: number;
}

const pending = new Map<string, PendingAction>();

function prune(): void {
	const now = Date.now();
	for (const [id, entry] of pending) if (entry.expiresAt <= now) pending.delete(id);
}

export function pendingModeration(id: string): PendingAction | null {
	prune();
	return pending.get(id) ?? null;
}

export function cancelModeration(id: string): void {
	pending.delete(id);
}

function resolveRole(guild: Guild, query: string): Role | null {
	const wanted = normalizeText(query);
	if (!wanted) return null;

	const candidates = [...guild.roles.cache.values()].filter((role) => role.id !== guild.id && !role.managed);
	const exact = candidates.find((role) => role.id === query || normalizeText(role.name) === wanted);
	if (exact) return exact;

	const partial = candidates.filter((role) => normalizeText(role.name).includes(wanted));
	return partial.length === 1 ? partial[0]! : null;
}

/** Qué le falta al bot (o a la acción) para poder hacerlo. `null` si todo está en orden. */
function problem(guild: Guild, target: GuildMember, action: ModerationAction, role: Role | null, ownerIds: ReadonlySet<string>): string | null {
	const me = guild.members.me;
	if (!me) return 'No pude verme a mí mismo en el servidor.';
	if (ownerIds.has(target.id) && action !== 'desconectar_voz' && action !== 'borrar_mensajes')
		return 'Esa persona es la dueña del bot: no se puede realizar esta acción sobre ella.';
	if (target.id === me.id) return 'No me puedo moderar a mí mismo.';

	const needs: Record<ModerationAction, [bigint, string]> = {
		timeout: [PermissionFlagsBits.ModerateMembers, 'Aislar temporalmente a miembros'],
		quitar_timeout: [PermissionFlagsBits.ModerateMembers, 'Aislar temporalmente a miembros'],
		kick: [PermissionFlagsBits.KickMembers, 'Expulsar miembros'],
		ban: [PermissionFlagsBits.BanMembers, 'Banear miembros'],
		dar_rol: [PermissionFlagsBits.ManageRoles, 'Gestionar roles'],
		quitar_rol: [PermissionFlagsBits.ManageRoles, 'Gestionar roles'],
		borrar_mensajes: [PermissionFlagsBits.ManageMessages, 'Gestionar mensajes'],
		desconectar_voz: [PermissionFlagsBits.MoveMembers, 'Mover miembros']
	};
	const [flag, label] = needs[action];
	if (action !== 'borrar_mensajes' && !me.permissions.has(flag)) return `Me falta el permiso "${label}".`;

	if (action === 'timeout' || action === 'quitar_timeout')
		return target.moderatable ? null : 'No puedo aislar a esa persona (es admin o tiene un rol por encima del mío).';
	if (action === 'kick') return target.kickable ? null : 'No puedo expulsar a esa persona (tiene un rol por encima del mío).';
	if (action === 'ban') return target.bannable ? null : 'No puedo banear a esa persona (tiene un rol por encima del mío).';
	if (action === 'desconectar_voz') {
		const channel = target.voice.channel;
		if (!channel) return 'Esa persona no está conectada a un canal de voz que pueda verificar.';
		return channel.permissionsFor(me)?.has(PermissionFlagsBits.MoveMembers) ? null : 'Me falta el permiso "Mover miembros" en ese canal de voz.';
	}
	if (action === 'borrar_mensajes') return null;

	if (!role) return 'No encontré ese rol (o es un rol de integración).';
	if (role.position >= me.roles.highest.position) return `El rol ${role.name} está por encima del mío.`;
	return target.manageable ? null : 'No puedo cambiarle los roles a esa persona (tiene un rol por encima del mío).';
}

export interface ModerationRequestInput {
	action: ModerationAction;
	targets: MemberRef[];
	minutes?: number;
	roles?: string[];
	amount?: number;
	scope?: 'canal' | 'servidor';
	reason?: string;
}

export interface ModerationRequestResult {
	message: string;
	proposalPosted: boolean;
}

const ACTION_LABEL: Record<ModerationAction, string> = {
	timeout: 'timeout',
	quitar_timeout: 'quitar el timeout',
	kick: 'expulsar (kick)',
	ban: 'banear',
	dar_rol: 'dar el rol',
	quitar_rol: 'sacar el rol',
	borrar_mensajes: 'borrar mensajes',
	desconectar_voz: 'desconectar de voz'
};

function naturalList(values: readonly string[]): string {
	if (values.length < 2) return values[0] ?? '';
	if (values.length === 2) return `${values[0]} y ${values[1]}`;
	return `${values.slice(0, -1).join(', ')} y ${values.at(-1)}`;
}

/** Detecta pedidos explícitos de moderación del dueño para no dejar la decisión de llamar la herramienta al azar del modelo. */
export function isExplicitModerationRequest(value: string): boolean {
	const text = value
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^\p{L}\p{N}]+/gu, ' ')
		.trim();
	const memberAction =
		/\b(?:ban\w*|perma\s*ban\w*|timeout|untimeout|aisl\w*|desaisl\w*|silenci\w*|silence\w*|(?:des|un)?mute\w*|call\w*|suspend\w*|castig\w*|kick\w*|kik\w*|expuls\w*|ech\w*|raj\w*|vol\w*|pate\w*)\b/.test(
			text
		);
	const roleVerb =
		/\b(?:dar\w*|da\w*|de\w*|pon\w*|asign\w*|agreg\w*|anad\w*|otorg\w*|met\w*|sum\w*|quit\w*|sac\w*|saqu\w*|remov\w*|retir\w*|revoc\w*|despoj\w*|baj\w*|sub\w*|mand\w*|give|add\w*|assign\w*)\b/;
	const roleAction = roleVerb.test(text) && /\b(?:rol(?:es)?|role(?:s)?|cargo(?:s)?|permisos?|rango)\b/.test(text);
	const messageVerb = /\b(?:borr\w*|elimin\w*|limpi\w*|purg\w*|wipe\w*|nuk\w*|delet\w*|clear\w*)\b/;
	const messageObject = /\b(?:mensajes?|messages?|msgs?|msg|chat|chats|conversaciones?|historial|canales?)\b/;
	const messageAction = messageVerb.test(text) && messageObject.test(text);
	const voiceContext = /\b(?:voz|voice|vc|vocal|voicechat|chat de voz|canal de voz)\b/;
	const voiceVerb = /\b(?:sac\w*|saqu\w*|mov\w*|muev\w*|tir\w*|baj\w*|kick\w*|expuls\w*|ech\w*|raj\w*|vol\w*|pate\w*)\b/;
	const voiceAction = /\b(?:desconect\w*|disconnect\w*)\b/.test(text) || (voiceVerb.test(text) && voiceContext.test(text));
	const kickByServer =
		/\b(?:sac\w*|saqu\w*|mand\w*|ech\w*|raj\w*|vol\w*|pate\w*|remov\w*)\b/.test(text) &&
		/\b(?:servidor|server|sv|discord|afuera|lobby)\b/.test(text);
	const action = memberAction || roleAction || messageAction || voiceAction || kickByServer;
	const requestCue =
		/\b(?:quiero(?: que)?|necesito(?: que)?|me gustaria(?: que)?|te pido(?: que)?|por favor|porfa|podes|podrias|queres(?: que)?|hace(?:lo|la|los|las|me)?|hagan|dale|propon\w*|pls|plz|plis|please)\b/.test(
			text
		);
	const clitic = '(?:(?:me|te|se|le|les|lo|la|los|las)){0,2}';
	const commandVerbs = [
		'ban',
		`ban(?:ear|ea|e|een)${clitic}`,
		`bann(?:ear|ea|e|een)${clitic}`,
		`perma\\s*ban(?:ear|ea|e|een)${clitic}`,
		`(?:desaisl|aisl)(?:ar|a|e|en)${clitic}`,
		'untimeout',
		'timeout',
		'mute',
		'unmute',
		'desmute',
		`(?:des|un)?mute(?:ar|a|e|en)${clitic}`,
		`silenci(?:ar|a|e|en)${clitic}`,
		'silence',
		`silence(?:ar|a|e|en)${clitic}`,
		`call(?:ar|a|e|en)${clitic}`,
		`(?:suspend|castig)(?:er|ir|ar|a|e|en)${clitic}`,
		'kick',
		`kick(?:ear|ea|e|een)${clitic}`,
		`kik(?:ear|ea|e|een)${clitic}`,
		`expuls(?:ar|a|e|en)${clitic}`,
		`ech(?:ar|a|e|en)${clitic}`,
		`raj(?:ar|a|e|en)${clitic}`,
		`vol(?:ar|a|e|en)${clitic}`,
		`pate(?:ar|a|e|en)${clitic}`,
		`mand(?:ar|a|e|en)${clitic}`,
		`give${clitic}`,
		`add(?:ed|s)?${clitic}`,
		`assign(?:ed|s)?${clitic}`,
		`dar${clitic}`,
		`da${clitic}`,
		`den${clitic}`,
		`pon(?:er|e|ga|gan)${clitic}`,
		`asign(?:ar|a|e|en)${clitic}`,
		`agreg(?:ar|a|e|ue|uen)${clitic}`,
		`anad(?:ir|a|e|i|an|en)${clitic}`,
		`otorg(?:ar|a|ue|uen)${clitic}`,
		`met(?:er|e|a|an|en)${clitic}`,
		`sum(?:ar|a|e|en)${clitic}`,
		`quit(?:ar|a|e|en)${clitic}`,
		`sac(?:ar|a|e|en)${clitic}`,
		`saqu(?:e|en|es)${clitic}`,
		`remov(?:er|e|an|en)${clitic}`,
		`retir(?:ar|a|e|en)${clitic}`,
		`revoc(?:ar|a|e|en)${clitic}`,
		`despoj(?:ar|a|e|en)${clitic}`,
		`baj(?:ar|a|e|en)${clitic}`,
		`sub(?:ir|i|e|an|en)${clitic}`,
		`borr(?:ar|a|e|en)${clitic}`,
		`elimin(?:ar|a|e|en)${clitic}`,
		`limpi(?:ar|a|e|en)${clitic}`,
		`purg(?:ar|a|e|en)${clitic}`,
		`(?:wipe|nuk|delet|clear)(?:ear|ea|a|e|en)${clitic}`,
		`(?:wipe|nuke|delete|clear|purge)${clitic}`,
		`(?:desconect|disconnect)(?:ar|a|e|en)${clitic}`,
		`disconnect${clitic}`,
		`mov(?:er|e)${clitic}`,
		`muev(?:e|an)${clitic}`,
		`tir(?:ar|a|e|en)${clitic}`
	];
	const commandVerb = new RegExp(String.raw`\b(?:${commandVerbs.join('|')})\b`).test(text);
	const directed = requestCue || commandVerb;
	const negated =
		/\b(?:no|nunca|jamas)(?:\s+(?:quiero(?: que)?|voy a|puedo|podes|podrias|queres|deberias)(?: que)?)?\s+(?:(?:(?:me|te|se|lo|la|los|las|les|le)\s+){0,2})(?:ban\w*|perma\s*ban\w*|aisl\w*|desaisl\w*|timeout|untimeout|silenci\w*|silence\w*|(?:des|un)?mute\w*|call\w*|suspend\w*|castig\w*|kick\w*|kik\w*|expuls\w*|ech\w*|raj\w*|vol\w*|pate\w*|mand\w*|borr\w*|elimin\w*|limpi\w*|purg\w*|wipe\w*|nuk\w*|delet\w*|clear\w*|desconect\w*|disconnect\w*|mov\w*|muev\w*|tir\w*|baj\w*|sub\w*|dar\w*|da\w*|den\w*|pon\w*|asign\w*|agreg\w*|anad\w*|otorg\w*|met\w*|sum\w*|quit\w*|sac\w*|saqu\w*|remov\w*|retir\w*|revoc\w*|despoj\w*)/.test(
			text
		);
	const informational =
		/\b(?:que significa|que quiere decir|que es|que son|que hago|como|por que|quien|donde|cuando|diferencia entre|saber|aprender|explicar|puedo|puede|posible|conviene)\b/.test(
			text
		);

	return action && directed && !negated && !informational;
}

async function collectMessagesToDelete(
	message: Message<true>,
	targetIds: ReadonlySet<string>,
	scope: 'canal' | 'servidor',
	amount: number
): Promise<{ messages: PendingMessage[]; skippedChannels: number; error: string | null }> {
	const me = message.guild.members.me;
	if (!me) return { messages: [], skippedChannels: 0, error: 'No pude verificar mis permisos en el servidor.' };

	const channelsById = new Map<string, GuildTextBasedChannel>();
	for (const channel of scope === 'servidor' ? message.guild.channels.cache.values() : [message.channel]) {
		if (channel.isTextBased() && !channel.isDMBased()) channelsById.set(channel.id, channel);
	}
	if (scope === 'servidor') {
		try {
			const activeThreads = await message.guild.channels.fetchActiveThreads();
			for (const channel of activeThreads.threads.values()) channelsById.set(channel.id, channel);
		} catch {
			return {
				messages: [],
				skippedChannels: 0,
				error: 'No pude enumerar los hilos activos del servidor; no preparé un borrado global incompleto.'
			};
		}
	}
	const channels = [...channelsById.values()];
	if (scope === 'canal' && channels.length === 0) return { messages: [], skippedChannels: 0, error: 'Este no es un canal de texto compatible.' };

	const cutoff = Date.now() - DELETE_HISTORY_WINDOW_MS;
	const found: Array<PendingMessage & { createdTimestamp: number }> = [];
	let scanned = 0;
	let skippedChannels = 0;

	for (const channel of channels) {
		const required = [PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages];
		if (!channel.permissionsFor(me)?.has(required)) {
			if (scope === 'canal')
				return { messages: [], skippedChannels, error: 'Me faltan permisos para ver el historial y borrar mensajes en este canal.' };
			skippedChannels++;
			continue;
		}

		let before: string | undefined;
		let channelMatches = 0;
		for (;;) {
			let page;
			try {
				page = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
			} catch (error) {
				if (scope === 'canal') return { messages: [], skippedChannels, error: `No pude leer el historial de este canal: ${String(error)}` };
				skippedChannels++;
				break;
			}
			if (page.size === 0) break;

			const ordered = [...page.values()].sort((a, b) => a.createdTimestamp - b.createdTimestamp);
			scanned += ordered.length;
			if (scanned > MAX_HISTORY_SCAN_MESSAGES) {
				return {
					messages: [],
					skippedChannels,
					error: 'Hay demasiado historial para revisar de forma segura en una sola búsqueda; no preparé ningún borrado.'
				};
			}

			for (const candidate of ordered) {
				if (!targetIds.has(candidate.author.id) || (scope === 'servidor' && candidate.createdTimestamp < cutoff)) continue;
				found.push({
					channelId: channel.id,
					messageId: candidate.id,
					targetId: candidate.author.id,
					createdTimestamp: candidate.createdTimestamp
				});
				channelMatches++;
			}

			const oldest = ordered[0]!;
			if (scope === 'canal' && found.length >= amount) break;
			if (scope === 'servidor' && (channelMatches >= amount || oldest.createdTimestamp < cutoff)) break;
			if (page.size < 100) break;
			before = oldest.id;
		}
	}

	found.sort((a, b) => b.createdTimestamp - a.createdTimestamp);
	return {
		messages: found.slice(0, amount).map(({ channelId, messageId, targetId }) => ({ channelId, messageId, targetId })),
		skippedChannels,
		error: null
	};
}

/**
 * Valida la acción y publica el pedido de confirmación con botones. No ejecuta la acción.
 */
export async function requestModeration(message: Message<true>, input: ModerationRequestInput): Promise<ModerationRequestResult> {
	const owners = await getOwnerIds();
	if (!owners.has(message.author.id)) return { message: 'Solo el dueño del bot puede pedir acciones de moderación.', proposalPosted: false };

	const { guild } = message;
	const targetRefs = [...new Map((input.targets ?? []).map((target) => [target.id, target])).values()];
	if (targetRefs.length === 0) return { message: 'Decime al menos un usuario del servidor para preparar la acción.', proposalPosted: false };
	if (targetRefs.length > MAX_MODERATION_TARGETS)
		return {
			message: `Puedo preparar hasta ${MAX_MODERATION_TARGETS} usuarios por propuesta. No se preparó ninguna acción.`,
			proposalPosted: false
		};

	const targets: Array<{ id: string; name: string; member: GuildMember }> = [];
	for (const targetRef of targetRefs) {
		let member = guild.members.cache.get(targetRef.id) ?? null;
		if (!member) {
			try {
				member = await guild.members.fetch(targetRef.id);
			} catch (error) {
				if (error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember) {
					return {
						message: `Discord no reconoce a ${targetRef.name} (ID ${targetRef.id}) como miembro de ${guild.name}; no preparé ninguna acción.`,
						proposalPosted: false
					};
				}
				container.logger.warn(`No pude consultar a ${targetRef.name} (${targetRef.id}) en ${guild.name}.`, error);
				return {
					message: `No pude verificar si ${targetRef.name} está en ${guild.name}; la consulta a Discord falló y no preparé ninguna acción.`,
					proposalPosted: false
				};
			}
		}
		targets.push({ id: member.id, name: member.displayName, member });
	}

	const roleAction = input.action === 'dar_rol' || input.action === 'quitar_rol';
	const roleQueries = (input.roles ?? []).map((role) => role.trim()).filter(Boolean);
	if (!roleAction && roleQueries.length > 0) return { message: 'Solo puedo incluir roles al dar o quitar roles.', proposalPosted: false };
	if (roleQueries.length > MAX_MODERATION_ROLES)
		return { message: `Puedo incluir hasta ${MAX_MODERATION_ROLES} roles por propuesta. No se preparó ninguna acción.`, proposalPosted: false };
	if (roleAction && roleQueries.length === 0) return { message: 'Decime qué rol querés dar o quitar.', proposalPosted: false };

	const roles: Role[] = [];
	for (const query of roleQueries) {
		const role = resolveRole(guild, query);
		if (!role)
			return { message: `No encontré el rol "${query}" (o hay más de una coincidencia). No preparé ninguna acción.`, proposalPosted: false };
		if (!roles.some((existing) => existing.id === role.id)) roles.push(role);
	}

	const minutes =
		input.action === 'timeout' ? Math.min(MAX_TIMEOUT_MINUTES, Math.max(1, Math.round(input.minutes ?? DEFAULT_TIMEOUT_MINUTES))) : null;
	const deleteScope = input.action === 'borrar_mensajes' ? (input.scope === 'servidor' ? 'servidor' : 'canal') : null;
	const defaultDeleteAmount = deleteScope === 'servidor' ? MAX_DELETE_MESSAGES : 10;
	const requestedDeleteAmount = Number.isFinite(input.amount) ? (input.amount ?? defaultDeleteAmount) : defaultDeleteAmount;
	const deleteAmount = input.action === 'borrar_mensajes' ? Math.min(MAX_DELETE_MESSAGES, Math.max(1, Math.round(requestedDeleteAmount))) : null;
	const deletion =
		deleteScope && deleteAmount
			? await collectMessagesToDelete(message, new Set(targets.map((target) => target.id)), deleteScope, deleteAmount)
			: null;
	if (deletion?.error) return { message: deletion.error, proposalPosted: false };
	if (deletion && deletion.messages.length === 0)
		return {
			message:
				deletion.skippedChannels > 0
					? 'No pude revisar canales con los permisos disponibles; no preparé ningún borrado.'
					: `No encontré mensajes${deleteScope === 'servidor' ? ' recientes' : ''} de ${naturalList(targets.map((target) => target.name))} para borrar en ${deleteScope === 'servidor' ? 'el servidor' : 'este canal'}.`,
			proposalPosted: false
		};

	const issues: string[] = [];
	for (const target of targets) {
		for (const role of roleAction ? roles : [null]) {
			const issue = problem(guild, target.member, input.action, role, owners);
			if (issue) issues.push(`${target.name}${role ? ` / ${role.name}` : ''}: ${issue}`);
		}
	}
	if (issues.length > 0) return { message: `No preparé el lote; no se hará ninguna acción. ${issues.join(' · ')}`, proposalPosted: false };

	const reason = (input.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || null;
	const entry: PendingAction = {
		id: randomUUID().slice(0, 8),
		guildId: guild.id,
		channelId: message.channelId,
		executorId: message.author.id,
		targets: targets.map(({ id, name }) => ({ id, name })),
		action: input.action,
		minutes,
		roles: roles.map(({ id, name }) => ({ id, name })),
		messageIds: deletion?.messages ?? [],
		deleteScope,
		reason,
		expiresAt: Date.now() + PENDING_TTL_MS
	};

	prune();
	pending.set(entry.id, entry);

	const deletionText =
		deletion && deleteScope
			? ` (${deletion.messages.length}${deleteAmount === deletion.messages.length ? '' : ` de ${deleteAmount}`} mensajes, ${deleteScope === 'servidor' ? 'canales de texto e hilos activos (no archivados) · últimos 14 días' : 'este canal'}${deletion.skippedChannels ? ` · ${deletion.skippedChannels} canales omitidos por permisos` : ''})`
			: '';
	const roleText = entry.roles.length > 0 ? ` ${entry.roles.map(({ name }) => `"${name}"`).join(', ')}` : '';
	const targetText = naturalList(entry.targets.map(({ name }) => `**${name}**`));
	const what = `${ACTION_LABEL[entry.action]}${minutes ? ` de ${minutes} min` : ''}${roleText}${deletionText} a ${targetText}${reason ? ` (motivo: ${reason})` : ''}`;
	const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder().setCustomId(`${MODERATION_PREFIX}:confirm:${entry.id}`).setLabel('Confirmar').setStyle(ButtonStyle.Danger),
		new ButtonBuilder().setCustomId(`${MODERATION_PREFIX}:cancel:${entry.id}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
	);

	await message.channel.send({
		content: `⚠️ **Confirmación de moderación**: ${what}.\nSolo el dueño puede confirmar. Vence en 3 minutos.`,
		components: [row],
		allowedMentions: { parse: [] }
	});
	return {
		message: `Pedí la confirmación en el canal (${what}). TODAVÍA NO SE HIZO NADA: se ejecuta recién si el dueño aprieta Confirmar.`,
		proposalPosted: true
	};
}

export interface ExecutionResult {
	ok: boolean;
	text: string;
}

/** Ejecuta una acción confirmada. Vuelve a verificar todo (permisos, jerarquía, dueño) por si cambió algo desde la propuesta. */
export async function executeModeration(id: string, userId: string, guild: Guild): Promise<ExecutionResult> {
	const owners = await getOwnerIds();
	if (!owners.has(userId)) return { ok: false, text: 'Solo el dueño del bot puede confirmar esto.' };

	const entry = pendingModeration(id);
	if (!entry || entry.guildId !== guild.id) return { ok: false, text: 'Esa acción venció o ya se resolvió.' };
	pending.delete(id);

	const record = (targetId: string, status: string, detail?: string) =>
		container.prisma.aiModeration
			.create({
				data: {
					guildId: entry.guildId,
					executorId: entry.executorId,
					targetId,
					action: entry.action,
					detail: detail ?? null,
					reason: entry.reason,
					status
				}
			})
			.catch((error: unknown) => container.logger.warn('No pude registrar la acción de moderación.', error));

	const targets: Array<{ id: string; name: string; member: GuildMember }> = [];
	for (const target of entry.targets) {
		try {
			const member = await guild.members.fetch({ user: target.id, force: true });
			targets.push({ ...target, member });
		} catch (error) {
			const isUnknownMember = error instanceof DiscordAPIError && error.code === RESTJSONErrorCodes.UnknownMember;
			const detail = isUnknownMember
				? `Discord ya no reconoce a ${target.name} como miembro de ${guild.name}.`
				: `No se pudo consultar a ${target.name}: ${String(error)}`;
			await Promise.all(entry.targets.map((item) => record(item.id, 'failed', `${detail} No se ejecutó ninguna parte del lote.`)));
			if (!isUnknownMember) container.logger.warn(`No pude volver a verificar a ${target.name} (${target.id}) en ${guild.name}.`, error);
			return { ok: false, text: `${detail} No se ejecutó ninguna parte del lote.` };
		}
	}

	const roles: Role[] = [];
	for (const roleRef of entry.roles) {
		try {
			const role = guild.roles.cache.get(roleRef.id) ?? (await guild.roles.fetch(roleRef.id));
			if (!role) throw new Error(`El rol ${roleRef.name} ya no existe.`);
			roles.push(role);
		} catch (error) {
			const detail = `No pude volver a verificar el rol ${roleRef.name}: ${String(error)}. No se ejecutó ninguna parte del lote.`;
			await Promise.all(entry.targets.map((target) => record(target.id, 'failed', detail)));
			container.logger.warn(`No pude volver a verificar el rol ${roleRef.name} (${roleRef.id}) en ${guild.name}.`, error);
			return { ok: false, text: detail };
		}
	}

	const isRoleAction = entry.action === 'dar_rol' || entry.action === 'quitar_rol';
	const issues: string[] = [];
	for (const target of targets) {
		for (const role of isRoleAction ? roles : [null]) {
			const issue = problem(guild, target.member, entry.action, role, owners);
			if (issue) issues.push(`${target.name}${role ? ` / ${role.name}` : ''}: ${issue}`);
		}
	}
	if (issues.length > 0) {
		const detail = `Lote abortado antes de ejecutar: ${issues.join(' · ')}`;
		await Promise.all(entry.targets.map((target) => record(target.id, 'failed', detail)));
		return { ok: false, text: `No se pudo ejecutar ninguna acción del lote. ${issues.join(' · ')}` };
	}

	const reason = `CapyGG (pedido por el dueño)${entry.reason ? `: ${entry.reason}` : ''}`;
	const completed = new Map<string, string[]>();
	const deletedByTarget = new Map<string, number>();
	let activeTargetId: string | null = null;
	const markCompleted = (targetId: string, detail: string) => completed.set(targetId, [...(completed.get(targetId) ?? []), detail]);
	try {
		if (entry.action === 'borrar_mensajes') {
			const me = guild.members.me;
			if (!me) throw new Error('No pude verificar mis permisos en el servidor.');
			for (const pendingMessage of entry.messageIds) {
				activeTargetId = pendingMessage.targetId;
				const channel = guild.channels.cache.get(pendingMessage.channelId) ?? (await guild.channels.fetch(pendingMessage.channelId));
				if (!channel?.isTextBased() || channel.isDMBased()) throw new Error(`El canal ${pendingMessage.channelId} ya no está disponible.`);
				if (
					!channel
						.permissionsFor(me)
						?.has([PermissionFlagsBits.ViewChannel, PermissionFlagsBits.ReadMessageHistory, PermissionFlagsBits.ManageMessages])
				) {
					throw new Error(`Me faltan permisos para borrar en el canal ${channel.id}.`);
				}

				const candidate = await channel.messages.fetch(pendingMessage.messageId);
				if (candidate.author.id !== pendingMessage.targetId) continue;
				if (entry.deleteScope === 'servidor' && candidate.createdTimestamp < Date.now() - DELETE_HISTORY_WINDOW_MS) continue;
				await candidate.delete();
				deletedByTarget.set(pendingMessage.targetId, (deletedByTarget.get(pendingMessage.targetId) ?? 0) + 1);
				markCompleted(pendingMessage.targetId, 'borrado de mensajes');
			}
			if (deletedByTarget.size === 0) throw new Error('No quedó ningún mensaje elegible para borrar.');
		} else {
			for (const target of targets) {
				activeTargetId = target.id;
				switch (entry.action) {
					case 'timeout':
						await target.member.timeout((entry.minutes ?? DEFAULT_TIMEOUT_MINUTES) * 60_000, reason);
						markCompleted(target.id, `timeout de ${entry.minutes ?? DEFAULT_TIMEOUT_MINUTES} min`);
						break;
					case 'quitar_timeout':
						await target.member.timeout(null, reason);
						markCompleted(target.id, 'quitar timeout');
						break;
					case 'kick':
						await target.member.kick(reason);
						markCompleted(target.id, 'kick');
						break;
					case 'ban':
						await guild.members.ban(target.id, { reason });
						markCompleted(target.id, 'ban');
						break;
					case 'dar_rol':
					case 'quitar_rol':
						for (const role of roles) {
							if (entry.action === 'dar_rol') await target.member.roles.add(role, reason);
							else await target.member.roles.remove(role, reason);
							markCompleted(target.id, `${ACTION_LABEL[entry.action]} "${role.name}"`);
						}
						break;
					case 'desconectar_voz':
						await target.member.voice.disconnect(reason);
						markCompleted(target.id, 'desconectar de voz');
						break;
				}
			}
		}
	} catch (error) {
		const detail = error instanceof Error ? error.message : String(error);
		await Promise.all(
			entry.targets.map((target) => {
				const completedForTarget = completed.get(target.id) ?? [];
				const status =
					target.id === activeTargetId && completedForTarget.length > 0 ? 'partial' : completedForTarget.length > 0 ? 'executed' : 'failed';
				return record(
					target.id,
					status,
					`${completedForTarget.length ? `Completado: ${completedForTarget.join(', ')}. ` : ''}${target.id === activeTargetId ? `Falló: ${detail}` : 'No se ejecutó por un fallo previo.'}`
				);
			})
		);
		const completedTargets = targets.filter((target) => completed.has(target.id)).map((target) => target.name);
		const partialText = completedTargets.length > 0 ? ` Se alcanzó a completar para ${naturalList(completedTargets)}.` : '';
		return { ok: false, text: `El lote se interrumpió: ${detail}.${partialText} Revisá el resultado antes de volver a pedirlo.` };
	}

	await Promise.all(
		entry.targets.map((target) =>
			record(
				target.id,
				'executed',
				entry.action === 'borrar_mensajes'
					? `${deletedByTarget.get(target.id) ?? 0} mensajes (${entry.deleteScope})`
					: entry.minutes
						? `${entry.minutes} min`
						: entry.roles.length > 0
							? entry.roles.map(({ name }) => name).join(', ')
							: undefined
			)
		)
	);
	const targetText = naturalList(entry.targets.map(({ name }) => name));
	const roleText = entry.roles.length > 0 ? ` ${naturalList(entry.roles.map(({ name }) => `"${name}"`))}` : '';
	const deletionText =
		entry.action === 'borrar_mensajes' ? ` (${[...deletedByTarget.values()].reduce((sum, count) => sum + count, 0)} mensajes)` : '';
	return {
		ok: true,
		text: `Hecho: ${ACTION_LABEL[entry.action]}${entry.minutes ? ` de ${entry.minutes} min` : ''}${roleText}${deletionText} a ${targetText}.`
	};
}
