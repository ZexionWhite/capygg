import { container } from '@sapphire/framework';
import { and } from '@prisma/orm-postgres/orm-client';
import type { Shape } from '@prisma/orm-postgres/components/runtime';
import { AttachmentBuilder, MessageFlags, type Guild, type GuildTextBasedChannel, type Message } from 'discord.js';
import type { Models } from '../../prisma/contract.js';
import { QUEUES } from '../constants.js';
import { createLogger } from '../logger.js';
import { cleanDisplayName, pickPositions, SR_QUEUE_IDS, type PositionKey } from '../profile/stats.js';
import type { ProfileRank } from '../profile/render.js';
import { isLfgQueue, LFG_QUEUES, type LfgQueue } from './constants.js';
import { buildLfgContainer, type LfgMessagePost } from './messages.js';
import { renderLfgImage, type LfgRenderMember, type LfgStatus } from './render.js';

const log = createLogger('lfg');

export type PostWithMembers = Shape<Models.public_LfgPost, { '+': 'members' }>;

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
	const stored = await container.prisma.orm.public.GuildRole.where({ guildId, key: roleKey }).first();
	return stored?.roleId ?? null;
}

/** Datos para dibujar a cada integrante. Todo sale de la base: no se le pide nada a Riot. */
async function loadRenderMembers(guild: Guild, post: PostWithMembers): Promise<LfgRenderMember[]> {
	const { prisma } = container;
	const ordered = [...post.members].sort((left, right) => Number(right.discordId === post.hostId) - Number(left.discordId === post.hostId) || left.joinedAt.getTime() - right.joinedAt.getTime());

	const accounts = await prisma.orm.public.RiotAccount.where((account) => account.discordId.in(ordered.map((member) => member.discordId))).all();
	const accountByDiscord = new Map(accounts.map((account) => [account.discordId, account]));

	const queueKey = post.queue === 'FLEX' ? QUEUES.FLEX : QUEUES.SOLO;
	const snapshots = await prisma.orm.public.RankSnapshot.where({ queue: queueKey })
		.where((snapshot) => snapshot.puuid.in(accounts.map((account) => account.puuid)))
		.orderBy((snapshot) => snapshot.createdAt.desc())
		.all();
	const rankByPuuid = new Map<string, ProfileRank>();
	for (const snapshot of snapshots) {
		if (rankByPuuid.has(snapshot.puuid) || snapshot.tier === 'UNRANKED') continue;
		rankByPuuid.set(snapshot.puuid, { tier: snapshot.tier, division: snapshot.division, lp: snapshot.lp, wins: snapshot.wins, losses: snapshot.losses });
	}

	const positionsByPuuid = new Map<string, PositionKey[]>();
	await Promise.all(
		accounts.map(async (account) => {
			const rows = await prisma.orm.public.MatchParticipant.where({ puuid: account.puuid })
				.where((participant) => participant.match.some((match) => match.queueId.in(SR_QUEUE_IDS)))
				.orderBy((participant) => participant.match.gameStartTimestamp.desc())
				.limit(60)
				.select('teamPosition', 'individualPosition')
				.all();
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
	return container.prisma.orm.public.LfgPost.where({ id: postId }).include('members').first();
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
	const previous = await prisma.orm.public.LfgPost.where({ guildId: guild.id, hostId: input.hostId })
		.where((post) => post.status.in(['OPEN', 'FULL']))
		.all();
	for (const old of previous) await closePost(guild, old.id, 'CLOSED').catch((error) => log.warn(`No pude cerrar la búsqueda ${old.id}.`, error));

	const memberIds = [...new Set([input.hostId, ...(input.extraMemberIds ?? [])])];
	const created = await prisma.orm.public.LfgPost.include('members').create({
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
		members: (members) => members.create(memberIds.map((discordId) => ({ discordId })))
	});

	try {
		const { payload, pingRoleId } = await buildPayload(guild, created);
		const message = await channel.send({ ...payload, allowedMentions: { roles: pingRoleId ? [pingRoleId] : [], users: [] } });
		await prisma.orm.public.LfgPost.where({ id: created.id }).updateFirst({ messageId: message.id });
		return { post: { ...created, messageId: message.id }, message };
	} catch (error) {
		await prisma.orm.public.LfgPost.where({ id: created.id }).deleteFirst().catch(() => undefined);
		throw error;
	}
}

export async function closePost(guild: Guild, postId: number, status: 'CLOSED' | 'EXPIRED'): Promise<void> {
	await withPostLock(postId, async () => {
		await container.prisma.orm.public.LfgPost.where({ id: postId }).updateFirst({ status });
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

		const account = await prisma.orm.public.RiotAccount.where({ discordId: userId }).first();
		if (!account) return { result: 'unverified', post };

		await prisma.orm.public.LfgMember.create({ postId, discordId: userId });
		const full = post.members.length + 1 >= post.slots;
		if (full) await prisma.orm.public.LfgPost.where({ id: postId }).updateFirst({ status: 'FULL' });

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

		await prisma.orm.public.LfgMember.where({ postId, discordId: userId }).deleteAll();
		if (post.status === 'FULL') await prisma.orm.public.LfgPost.where({ id: postId }).updateFirst({ status: 'OPEN' });
		await refreshPostMessage(guild, postId);
		return 'left';
	});
}

/* -------------------------------------------------------------------------- */
/*  Vencimiento (corre cada minuto)                                            */
/* -------------------------------------------------------------------------- */

export async function expireLfgPosts(): Promise<string> {
	const { prisma, client } = container;
	const now = new Date();
	const due = await prisma.orm.public.LfgPost.where((post) => and(post.status.in(['OPEN', 'FULL']), post.expiresAt.lte(now)))
		.limit(25)
		.all();

	let expired = 0;
	for (const post of due) {
		const guild = client.guilds.cache.get(post.guildId);
		try {
			if (guild) await closePost(guild, post.id, 'EXPIRED');
			else await prisma.orm.public.LfgPost.where({ id: post.id }).updateFirst({ status: 'EXPIRED' });
			expired++;
		} catch (error) {
			log.warn(`No pude vencer la búsqueda ${post.id}.`, error);
			await prisma.orm.public.LfgPost.where({ id: post.id }).updateFirst({ status: 'EXPIRED' }).catch(() => undefined);
		}
	}

	const purged = await prisma.orm.public.LfgPost.where((post) =>
		and(post.status.in(['CLOSED', 'EXPIRED']), post.createdAt.lt(new Date(Date.now() - RETENTION_MS)))
	).deleteAndCount();
	return `${expired} vencidas, ${purged} borradas`;
}
