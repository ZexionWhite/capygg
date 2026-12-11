import { container } from '@sapphire/framework';
import { AttachmentBuilder, MessageFlags, type Guild, type GuildTextBasedChannel, type Message } from 'discord.js';
import type { LfgMember, LfgPost } from '../../generated/prisma/client.js';
import { QUEUES } from '../constants.js';
import { createLogger } from '../logger.js';
import { cleanDisplayName, pickPositions, SR_QUEUE_IDS, type PositionKey } from '../profile/stats.js';
import type { ProfileRank } from '../profile/render.js';
import { isLfgQueue, LFG_QUEUES, type LfgQueue } from './constants.js';
import { buildLfgContainer, type LfgMessagePost } from './messages.js';
import { renderLfgImage, type LfgRenderMember, type LfgStatus } from './render.js';

const log = createLogger('lfg');

export type PostWithMembers = LfgPost & { members: LfgMember[] };

const RETENTION_MS = 7 * 24 * 60 * 60 * 1_000;

/* -------------------------------------------------------------------------- */
/*  Orden de operaciones sobre una misma búsqueda                              */
/* -------------------------------------------------------------------------- */

const locks = new Map<number, Promise<unknown>>();

/** Hace las operaciones de una misma búsqueda de a una, para que dos clics seguidos no se pisen. */
export function withPostLock<T>(postId: number, task: () => Promise<T>): Promise<T> {
	const previous = locks.get(postId) ?? Promise.resolve();
	const next = previous.catch(() => undefined).then(task);
	locks.set(postId, next);
	void next
		.catch(() => undefined)
		.finally(() => {
			if (locks.get(postId) === next) locks.delete(postId);
		});
	return next;
}

/* -------------------------------------------------------------------------- */
/*  Armado del mensaje                                                         */
/* -------------------------------------------------------------------------- */

function toMessagePost(post: PostWithMembers): LfgMessagePost & { queue: LfgQueue } {
	const queue: LfgQueue = isLfgQueue(post.queue) ? post.queue : 'NORMALS';
	return {
		id: post.id,
		kind: post.kind === 'DUO' ? 'DUO' : 'LFG',
		queue,
		slots: post.slots,
		hostRole: post.hostRole,
		seekRole: post.seekRole,
		note: post.note,
		status: post.status as LfgStatus,
		expiresAt: post.expiresAt
	};
}

async function queueRoleId(guildId: string, queue: LfgQueue): Promise<string | null> {
	const roleKey = LFG_QUEUES[queue].roleKey;
	if (!roleKey) return null;
	const stored = await container.prisma.guildRole.findUnique({ where: { guildId_key: { guildId, key: roleKey } } });
	return stored?.roleId ?? null;
}

/** Datos para dibujar a cada integrante. Todo sale de la base: no se le pide nada a Riot. */
async function loadRenderMembers(guild: Guild, post: PostWithMembers): Promise<LfgRenderMember[]> {
	const { prisma } = container;
	const ordered = [...post.members].sort((left, right) => Number(right.discordId === post.hostId) - Number(left.discordId === post.hostId) || left.joinedAt.getTime() - right.joinedAt.getTime());

	const accounts = await prisma.riotAccount.findMany({ where: { discordId: { in: ordered.map((member) => member.discordId) } } });
	const accountByDiscord = new Map(accounts.map((account) => [account.discordId, account]));

	const queueKey = post.queue === 'FLEX' ? QUEUES.FLEX : QUEUES.SOLO;
	const snapshots = await prisma.rankSnapshot.findMany({
		where: { queue: queueKey, puuid: { in: accounts.map((account) => account.puuid) } },
		orderBy: { createdAt: 'desc' }
	});
	const rankByPuuid = new Map<string, ProfileRank>();
	for (const snapshot of snapshots) {
		if (rankByPuuid.has(snapshot.puuid) || snapshot.tier === 'UNRANKED') continue;
		rankByPuuid.set(snapshot.puuid, { tier: snapshot.tier, division: snapshot.division, lp: snapshot.lp, wins: snapshot.wins, losses: snapshot.losses });
	}

	const positionsByPuuid = new Map<string, PositionKey[]>();
	await Promise.all(
		accounts.map(async (account) => {
			const rows = await prisma.matchParticipant.findMany({
				where: { puuid: account.puuid, match: { queueId: { in: SR_QUEUE_IDS } } },
				orderBy: { match: { gameStartTimestamp: 'desc' } },
				take: 60,
				select: { teamPosition: true, individualPosition: true }
			});
			positionsByPuuid.set(account.puuid, pickPositions(rows, null).map((position) => position.key).slice(0, 2));
		})
	);

	const members: LfgRenderMember[] = [];
	for (const member of ordered) {
		const account = accountByDiscord.get(member.discordId);
		if (!account) continue;

		const discordMember = guild.members.cache.get(member.discordId) ?? (await guild.members.fetch(member.discordId).catch(() => null));
		members.push({
			displayName: cleanDisplayName(discordMember?.displayName ?? account.gameName, account.gameName),
			gameName: account.gameName,
			tagLine: account.tagLine,
			profileIconId: account.profileIconId ?? 0,
			rank: rankByPuuid.get(account.puuid) ?? null,
			positions: positionsByPuuid.get(account.puuid) ?? [],
			isHost: member.discordId === post.hostId
		});
	}
	return members;
}

async function buildPayload(guild: Guild, post: PostWithMembers) {
	const messagePost = toMessagePost(post);
	const members = await loadRenderMembers(guild, post);
	const hostName = members.find((member) => member.isHost)?.displayName ?? 'Alguien';

	const image = await renderLfgImage({
		queue: messagePost.queue,
		kind: messagePost.kind,
		slots: post.slots,
		members,
		status: messagePost.status,
		guildName: guild.name,
		duo: messagePost.kind === 'DUO' ? { hostRole: post.hostRole, seekRole: post.seekRole ?? 'ANY' } : undefined
	});

	const attachmentName = `lfg-${post.id}-${Date.now()}.png`;
	const pingRoleId = messagePost.kind === 'LFG' && messagePost.status === 'OPEN' ? await queueRoleId(guild.id, messagePost.queue) : null;

	return {
		pingRoleId,
		payload: {
			components: [buildLfgContainer({ post: messagePost, hostName, memberIds: post.members.map((member) => member.discordId), pingRoleId, attachmentName })],
			files: [new AttachmentBuilder(image, { name: attachmentName, description: 'Tarjeta de la búsqueda' })],
			flags: MessageFlags.IsComponentsV2 as const
		}
	};
}

/* -------------------------------------------------------------------------- */
/*  Crear, actualizar y cerrar                                                 */
/* -------------------------------------------------------------------------- */

export async function loadPost(postId: number): Promise<PostWithMembers | null> {
	return container.prisma.lfgPost.findUnique({ where: { id: postId }, include: { members: true } });
}

/** Vuelve a dibujar el mensaje de una búsqueda con su estado actual. */
export async function refreshPostMessage(guild: Guild, postId: number): Promise<void> {
	const post = await loadPost(postId);
	if (!post?.messageId) return;

	const channel = await guild.channels.fetch(post.channelId).catch(() => null);
	if (!channel || !('messages' in channel)) return;
	const message = await channel.messages.fetch(post.messageId).catch(() => null);
	if (!message) return;

	const { payload } = await buildPayload(guild, post);
	await message.edit({ ...payload, attachments: [], allowedMentions: { parse: [] } });
}

export interface CreatePostInput {
	guild: Guild;
	channel: GuildTextBasedChannel;
	hostId: string;
	kind: 'LFG' | 'DUO';
	queue: LfgQueue;
	slots: number;
	hostRole?: string | null;
	seekRole?: string | null;
	note?: string | null;
	/** Integrantes que ya están (además de quien publica). */
	extraMemberIds?: readonly string[];
	ttlMs: number;
}

export async function createPost(input: CreatePostInput): Promise<{ post: PostWithMembers; message: Message<true> }> {
	const { prisma } = container;
	const { guild, channel } = input;

	// Una persona tiene una sola búsqueda abierta por servidor: la anterior se cierra.
	const previous = await prisma.lfgPost.findMany({ where: { guildId: guild.id, hostId: input.hostId, status: { in: ['OPEN', 'FULL'] } } });
	for (const old of previous) await closePost(guild, old.id, 'CLOSED').catch((error) => log.warn(`No pude cerrar la búsqueda ${old.id}.`, error));

	const memberIds = [...new Set([input.hostId, ...(input.extraMemberIds ?? [])])];
	const created = await prisma.lfgPost.create({
		data: {
			guildId: guild.id,
			channelId: channel.id,
			hostId: input.hostId,
			kind: input.kind,
			queue: input.queue,
			slots: input.slots,
			hostRole: input.hostRole ?? null,
			seekRole: input.seekRole ?? null,
			note: input.note ?? null,
			status: memberIds.length >= input.slots ? 'FULL' : 'OPEN',
			expiresAt: new Date(Date.now() + input.ttlMs),
			members: { create: memberIds.map((discordId) => ({ discordId })) }
		},
		include: { members: true }
	});

	try {
		const { payload, pingRoleId } = await buildPayload(guild, created);
		const message = await channel.send({ ...payload, allowedMentions: { roles: pingRoleId ? [pingRoleId] : [], users: [] } });
		await prisma.lfgPost.update({ where: { id: created.id }, data: { messageId: message.id } });
		return { post: { ...created, messageId: message.id }, message };
	} catch (error) {
		await prisma.lfgPost.delete({ where: { id: created.id } }).catch(() => undefined);
		throw error;
	}
}

export async function closePost(guild: Guild, postId: number, status: 'CLOSED' | 'EXPIRED'): Promise<void> {
	await withPostLock(postId, async () => {
		await container.prisma.lfgPost.update({ where: { id: postId }, data: { status } });
		await refreshPostMessage(guild, postId);
	});
}

/* -------------------------------------------------------------------------- */
/*  Unirse y salir                                                             */
/* -------------------------------------------------------------------------- */

export type JoinResult = 'joined' | 'already' | 'full' | 'closed' | 'unverified' | 'missing';

export async function joinPost(guild: Guild, postId: number, userId: string): Promise<{ result: JoinResult; post: PostWithMembers | null }> {
	return withPostLock(postId, async () => {
		const { prisma } = container;
		const post = await loadPost(postId);
		if (!post) return { result: 'missing', post: null };
		if (post.status === 'CLOSED' || post.status === 'EXPIRED' || post.expiresAt.getTime() <= Date.now()) return { result: 'closed', post };
		if (post.members.some((member) => member.discordId === userId)) return { result: 'already', post };
		if (post.status === 'FULL' || post.members.length >= post.slots) return { result: 'full', post };

		const account = await prisma.riotAccount.findUnique({ where: { discordId: userId } });
		if (!account) return { result: 'unverified', post };

		await prisma.lfgMember.create({ data: { postId, discordId: userId } });
		const full = post.members.length + 1 >= post.slots;
		if (full) await prisma.lfgPost.update({ where: { id: postId }, data: { status: 'FULL' } });

		const updated = await loadPost(postId);
		await refreshPostMessage(guild, postId);
		return { result: 'joined', post: updated };
	});
}

export type LeaveResult = 'left' | 'not-member' | 'host' | 'closed' | 'missing';

export async function leavePost(guild: Guild, postId: number, userId: string): Promise<LeaveResult> {
	return withPostLock(postId, async () => {
		const { prisma } = container;
		const post = await loadPost(postId);
		if (!post) return 'missing';
		if (post.status === 'CLOSED' || post.status === 'EXPIRED') return 'closed';
		if (post.hostId === userId) return 'host';
		if (!post.members.some((member) => member.discordId === userId)) return 'not-member';

		await prisma.lfgMember.deleteMany({ where: { postId, discordId: userId } });
		if (post.status === 'FULL') await prisma.lfgPost.update({ where: { id: postId }, data: { status: 'OPEN' } });
		await refreshPostMessage(guild, postId);
		return 'left';
	});
}

/* -------------------------------------------------------------------------- */
/*  Vencimiento (corre cada minuto)                                            */
/* -------------------------------------------------------------------------- */

export async function expireLfgPosts(): Promise<string> {
	const { prisma, client } = container;
	const due = await prisma.lfgPost.findMany({ where: { status: { in: ['OPEN', 'FULL'] }, expiresAt: { lte: new Date() } }, take: 25 });

	let expired = 0;
	for (const post of due) {
		const guild = client.guilds.cache.get(post.guildId);
		try {
			if (guild) await closePost(guild, post.id, 'EXPIRED');
			else await prisma.lfgPost.update({ where: { id: post.id }, data: { status: 'EXPIRED' } });
			expired++;
		} catch (error) {
			log.warn(`No pude vencer la búsqueda ${post.id}.`, error);
			await prisma.lfgPost.update({ where: { id: post.id }, data: { status: 'EXPIRED' } }).catch(() => undefined);
		}
	}

	const purged = await prisma.lfgPost.deleteMany({ where: { status: { in: ['CLOSED', 'EXPIRED'] }, createdAt: { lt: new Date(Date.now() - RETENTION_MS) } } });
	return `${expired} vencidas, ${purged.count} borradas`;
}
