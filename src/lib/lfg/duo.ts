import { container } from '@sapphire/framework';
import { AttachmentBuilder, MessageFlags, type Guild } from 'discord.js';
import { QUEUES } from '../constants.js';
import { createLogger } from '../logger.js';
import { getNotificationPreference, markDuoDmSent } from '../notifications.js';
import { cleanDisplayName, normalizeLane, SR_QUEUE_IDS } from '../profile/stats.js';
import { DUO_DM_COOLDOWN_MS, DUO_MAX_DMS, type DuoQueue, type LfgQueue, type SeekRole } from './constants.js';
import { laneSharesFrom, rankDuoCandidates, UNRANKED, type DuoCandidate } from './matching.js';
import type { DuoRank } from './duo-rules.js';
import { buildDuoDmContainer } from './messages.js';

const log = createLogger('duo');

/** Pausa entre un DM y el siguiente, para no pegarle de golpe a la API de Discord. */
const DM_SPACING_MS = 400;

/**
 * Busca a quién avisarle de un dúo: miembros verificados del servidor con los avisos activados,
 * de la misma liga (o una más o una menos) y con el rol que se busca. Todo sale de la base.
 */
export async function findDuoRecipients(options: { guild: Guild; hostId: string; queue: DuoQueue; hostRank: DuoRank | null | undefined; seekRole: SeekRole }): Promise<string[]> {
	const { prisma } = container;
	const { guild } = options;

	if (guild.members.cache.size < guild.memberCount) await guild.members.fetch();

	const accounts = (await prisma.orm.public.RiotAccount.all()).filter((account) => {
		if (account.discordId === options.hostId) return false;
		const member = guild.members.cache.get(account.discordId);
		return Boolean(member && !member.user.bot);
	});
	if (accounts.length === 0) return [];

	// Avisos activados y sin un DM de dúo reciente.
	const preferences = await prisma.orm.public.UserNotificationPreference.where((preference) =>
		preference.discordId.in(accounts.map((account) => account.discordId))
	).all();
	const preferenceById = new Map(preferences.map((row) => [row.discordId, row]));
	const now = Date.now();
	const reachable = accounts.filter((account) => {
		const preference = preferenceById.get(account.discordId);
		if (preference && !preference.duoDms) return false;
		return !preference?.lastDuoDmAt || now - preference.lastDuoDmAt.getTime() >= DUO_DM_COOLDOWN_MS;
	});
	if (reachable.length === 0) return [];

	// Elo guardado en la cola buscada.
	const queueKey = options.queue === 'FLEX' ? QUEUES.FLEX : QUEUES.SOLO;
	const snapshots = await prisma.orm.public.RankSnapshot.where({ queue: queueKey })
		.where((snapshot) => snapshot.puuid.in(reachable.map((account) => account.puuid)))
		.orderBy((snapshot) => snapshot.createdAt.desc())
		.all();
	const rankByPuuid = new Map<string, DuoRank>();
	for (const snapshot of snapshots) if (!rankByPuuid.has(snapshot.puuid)) rankByPuuid.set(snapshot.puuid, { tier: snapshot.tier, division: snapshot.division, lp: snapshot.lp });

	const candidates: DuoCandidate[] = await Promise.all(
		reachable.map(async (account) => {
			const rows = await prisma.orm.public.MatchParticipant.where({ puuid: account.puuid })
				.where((participant) => participant.match.some((match) => match.queueId.in(SR_QUEUE_IDS)))
				.orderBy((participant) => participant.match.gameStartTimestamp.desc())
				.limit(60)
				.select('teamPosition', 'individualPosition')
				.all();
			const { shares, games } = laneSharesFrom(rows.map((row) => ({ lane: normalizeLane(row.teamPosition) ?? normalizeLane(row.individualPosition) })));
			return { discordId: account.discordId, rank: rankByPuuid.get(account.puuid) ?? UNRANKED, laneShares: shares, games };
		})
	);

	return rankDuoCandidates({ queue: options.queue, hostRank: options.hostRank ?? UNRANKED, seekRole: options.seekRole, candidates, limit: DUO_MAX_DMS }).map((candidate) => candidate.discordId);
}

export interface DuoDmInput {
	guild: Guild;
	recipientIds: readonly string[];
	hostId: string;
	hostName: string;
	queue: DuoQueue;
	hostRole: string | null;
	seekRole: SeekRole;
	postUrl: string | null;
	card: Buffer;
}

/** Manda el DM de dúo a cada candidato. Devuelve a quiénes les llegó (los que tienen los DMs cerrados se saltean). */
export async function sendDuoDms(input: DuoDmInput): Promise<string[]> {
	const delivered: string[] = [];

	for (const recipientId of input.recipientIds) {
		try {
			// Se vuelve a mirar la preferencia justo antes de escribir, por si la cambió en el medio.
			if (!(await getNotificationPreference(recipientId)).duoDms) continue;

			const member = input.guild.members.cache.get(recipientId);
			const user = member?.user ?? (await container.client.users.fetch(recipientId));
			const attachmentName = `duo-${input.hostId}.png`;

			await user.send({
				components: [
					buildDuoDmContainer({
						recipientName: cleanDisplayName(member?.displayName ?? user.globalName ?? user.username, user.username),
						hostName: input.hostName,
						hostId: input.hostId,
						guildName: input.guild.name,
						queue: input.queue as LfgQueue,
						hostRole: input.hostRole,
						seekRole: input.seekRole,
						postUrl: input.postUrl,
						attachmentName
					})
				],
				files: [new AttachmentBuilder(input.card, { name: attachmentName, description: `Tarjeta de ${input.hostName}` })],
				flags: MessageFlags.IsComponentsV2
			});
			delivered.push(recipientId);
		} catch (error) {
			// 50007: tiene los mensajes directos cerrados. No es un error nuestro.
			log.debug(`No pude escribirle a ${recipientId}: ${String(error)}`);
		}

		await new Promise((resolve) => setTimeout(resolve, DM_SPACING_MS));
	}

	await markDuoDmSent(delivered);
	return delivered;
}
