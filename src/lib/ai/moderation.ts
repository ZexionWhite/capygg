import { randomUUID } from 'node:crypto';
import { container } from '@sapphire/framework';
import { ActionRowBuilder, ButtonBuilder, ButtonStyle, PermissionFlagsBits, type Guild, type GuildMember, type Message, type Role } from 'discord.js';
import { getOwnerIds } from '../owner.js';
import type { MemberRef } from './identity.js';
import { normalizeText } from './lol-data.js';

/**
 * Moderación pedida por el dueño. La IA nunca ejecuta nada por su cuenta: solo puede PROPONER una acción, y la herramienta
 * existe únicamente cuando quien escribe es el dueño del bot (decidido por ID de Discord en el código, no por lo que alguien
 * diga). La propuesta se publica con botones y se ejecuta recién cuando el dueño confirma. Queda registrada en la base.
 */
export type ModerationAction = 'timeout' | 'quitar_timeout' | 'kick' | 'ban' | 'dar_rol' | 'quitar_rol';

export const MODERATION_ACTIONS: readonly ModerationAction[] = ['timeout', 'quitar_timeout', 'kick', 'ban', 'dar_rol', 'quitar_rol'];
const MAX_TIMEOUT_MINUTES = 28 * 24 * 60;
const DEFAULT_TIMEOUT_MINUTES = 10;
const PENDING_TTL_MS = 3 * 60_000;
export const MODERATION_PREFIX = 'aimod';

export interface PendingAction {
	id: string;
	guildId: string;
	channelId: string;
	executorId: string;
	targetId: string;
	targetName: string;
	action: ModerationAction;
	minutes: number | null;
	roleId: string | null;
	roleName: string | null;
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
	if (ownerIds.has(target.id)) return 'Esa persona es la dueña del bot: no se la modera desde acá.';
	if (target.id === me.id) return 'No me puedo moderar a mí mismo.';

	const needs: Record<ModerationAction, [bigint, string]> = {
		timeout: [PermissionFlagsBits.ModerateMembers, 'Aislar temporalmente a miembros'],
		quitar_timeout: [PermissionFlagsBits.ModerateMembers, 'Aislar temporalmente a miembros'],
		kick: [PermissionFlagsBits.KickMembers, 'Expulsar miembros'],
		ban: [PermissionFlagsBits.BanMembers, 'Banear miembros'],
		dar_rol: [PermissionFlagsBits.ManageRoles, 'Gestionar roles'],
		quitar_rol: [PermissionFlagsBits.ManageRoles, 'Gestionar roles']
	};
	const [flag, label] = needs[action];
	if (!me.permissions.has(flag)) return `Me falta el permiso "${label}".`;

	if (action === 'timeout' || action === 'quitar_timeout') return target.moderatable ? null : 'No puedo aislar a esa persona (es admin o tiene un rol por encima del mío).';
	if (action === 'kick') return target.kickable ? null : 'No puedo expulsar a esa persona (tiene un rol por encima del mío).';
	if (action === 'ban') return target.bannable ? null : 'No puedo banear a esa persona (tiene un rol por encima del mío).';

	if (!role) return 'No encontré ese rol (o es un rol de integración).';
	if (role.position >= me.roles.highest.position) return `El rol ${role.name} está por encima del mío.`;
	return target.manageable ? null : 'No puedo cambiarle los roles a esa persona (tiene un rol por encima del mío).';
}

export interface ModerationRequestInput {
	action: ModerationAction;
	target: MemberRef;
	minutes?: number;
	role?: string;
	reason?: string;
}

const ACTION_LABEL: Record<ModerationAction, string> = { timeout: 'timeout', quitar_timeout: 'quitar el timeout', kick: 'expulsar (kick)', ban: 'banear', dar_rol: 'dar el rol', quitar_rol: 'sacar el rol' };

/**
 * Valida la acción y publica el pedido de confirmación con botones. Devuelve el texto que se le pasa al modelo: siempre
 * aclara que todavía NO se hizo nada, para que no afirme lo contrario.
 */
export async function requestModeration(message: Message<true>, input: ModerationRequestInput): Promise<string> {
	const owners = await getOwnerIds();
	if (!owners.has(message.author.id)) return 'Solo el dueño del bot puede pedir acciones de moderación.';

	const { guild } = message;
	const target = guild.members.cache.get(input.target.id) ?? (await guild.members.fetch(input.target.id).catch(() => null));
	if (!target) return `${input.target.name} no está en el servidor.`;

	const role = input.action === 'dar_rol' || input.action === 'quitar_rol' ? resolveRole(guild, input.role ?? '') : null;
	const issue = problem(guild, target, input.action, role, owners);
	if (issue) return `No se puede: ${issue}`;

	const minutes = input.action === 'timeout' ? Math.min(MAX_TIMEOUT_MINUTES, Math.max(1, Math.round(input.minutes ?? DEFAULT_TIMEOUT_MINUTES))) : null;
	const reason = (input.reason ?? '').replace(/\s+/g, ' ').trim().slice(0, 200) || null;
	const entry: PendingAction = {
		id: randomUUID().slice(0, 8),
		guildId: guild.id,
		channelId: message.channelId,
		executorId: message.author.id,
		targetId: target.id,
		targetName: input.target.name,
		action: input.action,
		minutes,
		roleId: role?.id ?? null,
		roleName: role?.name ?? null,
		reason,
		expiresAt: Date.now() + PENDING_TTL_MS
	};

	prune();
	pending.set(entry.id, entry);

	const what = `${ACTION_LABEL[entry.action]}${minutes ? ` de ${minutes} min` : ''}${entry.roleName ? ` "${entry.roleName}"` : ''} a **${entry.targetName}**${reason ? ` (motivo: ${reason})` : ''}`;
	const row = new ActionRowBuilder<ButtonBuilder>().addComponents(
		new ButtonBuilder().setCustomId(`${MODERATION_PREFIX}:confirm:${entry.id}`).setLabel('Confirmar').setStyle(ButtonStyle.Danger),
		new ButtonBuilder().setCustomId(`${MODERATION_PREFIX}:cancel:${entry.id}`).setLabel('Cancelar').setStyle(ButtonStyle.Secondary)
	);

	await message.channel.send({ content: `⚠️ **Confirmación de moderación**: ${what}.\nSolo el dueño puede confirmar. Vence en 3 minutos.`, components: [row], allowedMentions: { parse: [] } });
	return `Pedí la confirmación en el canal (${what}). TODAVÍA NO SE HIZO NADA: se ejecuta recién si el dueño aprieta Confirmar. No digas que ya se hizo.`;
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

	const record = (status: string, detail?: string) =>
		container.prisma.aiModeration
			.create({ data: { guildId: entry.guildId, executorId: entry.executorId, targetId: entry.targetId, action: entry.action, detail: detail ?? null, reason: entry.reason, status } })
			.catch((error: unknown) => container.logger.warn('No pude registrar la acción de moderación.', error));

	const target = await guild.members.fetch(entry.targetId).catch(() => null);
	if (!target) {
		await record('failed', 'la persona ya no está');
		return { ok: false, text: `${entry.targetName} ya no está en el servidor.` };
	}

	const role = entry.roleId ? (guild.roles.cache.get(entry.roleId) ?? null) : null;
	const issue = problem(guild, target, entry.action, role, owners);
	if (issue) {
		await record('failed', issue);
		return { ok: false, text: `No se pudo: ${issue}` };
	}

	const reason = `CapyGG (pedido por el dueño)${entry.reason ? `: ${entry.reason}` : ''}`;
	try {
		switch (entry.action) {
			case 'timeout':
				await target.timeout((entry.minutes ?? DEFAULT_TIMEOUT_MINUTES) * 60_000, reason);
				break;
			case 'quitar_timeout':
				await target.timeout(null, reason);
				break;
			case 'kick':
				await target.kick(reason);
				break;
			case 'ban':
				await guild.members.ban(target.id, { reason });
				break;
			case 'dar_rol':
				await target.roles.add(role!, reason);
				break;
			case 'quitar_rol':
				await target.roles.remove(role!, reason);
				break;
		}
	} catch (error) {
		await record('failed', String(error));
		return { ok: false, text: 'Discord rechazó la acción.' };
	}

	await record('executed', entry.minutes ? `${entry.minutes} min` : (entry.roleName ?? undefined));
	return { ok: true, text: `Hecho: ${ACTION_LABEL[entry.action]}${entry.minutes ? ` de ${entry.minutes} min` : ''}${entry.roleName ? ` "${entry.roleName}"` : ''} a ${entry.targetName}.` };
}
