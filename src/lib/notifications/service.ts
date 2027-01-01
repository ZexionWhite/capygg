import { container } from '@sapphire/framework';
import { and } from '@prisma/orm-postgres/orm-client';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Guild } from 'discord.js';
import type { Models } from '../../prisma/contract.js';
import { createLogger } from '../logger.js';
import { cleanDisplayName, REMAKE_MAX_SECONDS } from '../profile/stats.js';
import { NOTIFICATIONS } from './config.js';
import { detectRankChange, detectStreaks, type PlayerEvent, type StoredState } from './detect.js';
import { formatEvent } from './messages.js';
import { rankOrdinal } from './ranks.js';

const log = createLogger('notifications');

type RiotAccount = Scalars<Models.public_RiotAccount>;

/** Rango de Solo/Duo tal como lo informa Riot (`PLATINUM`, `II`, 52). `null` si no tiene rango. */
export interface ObservedRank {
	tier: string;
	division: string | null;
	lp: number;
}

function unchanged(stored: StoredState, next: StoredState): boolean {
	return (
		stored.rankOrdinal === next.rankOrdinal &&
		stored.peakOrdinal === next.peakOrdinal &&
		stored.lp === next.lp &&
		stored.lpMilestone === next.lpMilestone &&
		stored.winStreak === next.winStreak &&
		stored.lossStreak === next.lossStreak
	);
}

/**
 * Mira qué cambió en una cuenta desde la última revisión (rango, peak, hitos de LP, rachas) y lo avisa en el canal
 * de notificaciones de cada servidor donde esté la persona y haya uno configurado.
 *
 * El estado se guarda siempre, haya canal o no, así que activar el canal más adelante no dispara avisos viejos.
 * La primera vez que se ve una cuenta solo se guarda, sin avisar.
 */
export async function observePlayer(account: RiotAccount, rank: ObservedRank | null, guilds: readonly Guild[]): Promise<PlayerEvent[]> {
	const { prisma } = container;

	const stored = await prisma.orm.public.PlayerNotificationState.where({ puuid: account.puuid }).first();
	const previous: StoredState | null = stored
		? {
				rankOrdinal: stored.rankOrdinal,
				peakOrdinal: stored.peakOrdinal,
				lp: stored.lp,
				lpMilestone: stored.lpMilestone,
				winStreak: stored.winStreak,
				lossStreak: stored.lossStreak
			}
		: null;

	const rankChange = detectRankChange(previous, { ordinal: rank ? rankOrdinal(rank.tier, rank.division) : null, lp: rank?.lp ?? 0 });

	// Resultados de Solo/Duo, del más nuevo al más viejo, sin remakes.
	const recent = await prisma.orm.public.MatchParticipant.where({ puuid: account.puuid })
		.where((participant) =>
			participant.match.some((match) => and(match.queueId.eq(NOTIFICATIONS.streakQueueId), match.gameDuration.gte(REMAKE_MAX_SECONDS)))
		)
		.orderBy((participant) => participant.match.gameStartTimestamp.desc())
		.limit(NOTIFICATIONS.streakLookback)
		.select('win')
		.all();
	const streaks = detectStreaks(previous, recent.map((row) => row.win));

	const next: StoredState = { ...rankChange.next, ...streaks.next };
	if (!previous || !unchanged(previous, next)) {
		await prisma.orm.public.PlayerNotificationState.upsert({ create: { puuid: account.puuid, ...next }, update: next });
	}

	const events = [...rankChange.events, ...streaks.events].slice(0, NOTIFICATIONS.maxEventsPerPlayer);
	if (events.length > 0 && guilds.length > 0) await publish(account, events, guilds);
	return events;
}

async function publish(account: RiotAccount, events: readonly PlayerEvent[], guilds: readonly Guild[]): Promise<void> {
	const configs = await container.prisma.orm.public.Guild
		.where((guild) => and(guild.id.in(guilds.map((candidate) => candidate.id)), guild.notificationsChannelId.isNotNull()))
		.select('id', 'notificationsChannelId')
		.all();

	for (const config of configs) {
		const guild = guilds.find((candidate) => candidate.id === config.id);
		if (!guild || !config.notificationsChannelId) continue;

		const channel = await guild.channels.fetch(config.notificationsChannelId).catch(() => null);
		if (!channel || !channel.isTextBased() || channel.isDMBased()) continue;

		const raw = guild.members.cache.get(account.discordId)?.displayName ?? account.gameName;
		// Sin caracteres de formato de Markdown: el nombre va en negrita y no tiene que romperla.
		const name = cleanDisplayName(raw, account.gameName).replace(/[*_~`|>\\]/g, '');

		for (const event of events) {
			await channel
				.send({ content: formatEvent(name, event), allowedMentions: { parse: [] } })
				.catch((error: unknown) => log.warn(`No pude enviar el aviso en ${config.notificationsChannelId}: ${String(error)}`));
		}
	}
}
