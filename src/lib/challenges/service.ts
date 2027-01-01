import { createHash } from 'node:crypto';
import { container } from '@sapphire/framework';
import { ActionRowBuilder, AttachmentBuilder, ButtonBuilder, ButtonStyle, MediaGalleryBuilder, MediaGalleryItemBuilder, MessageFlags, type ContainerBuilder, type Guild } from 'discord.js';
import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models } from '../../prisma/contract.js';
import { createLogger } from '../logger.js';
import { cleanDisplayName } from '../profile/stats.js';
import { card, text } from '../ui.js';
import { getTemplate } from './catalog.js';
import { CustomEmoji } from '../custom-emojis.js';
import {
	ensureWeek,
	loadGuildAccounts,
	loadWeekMatches,
	loadWeekProgress,
	markAnnounced,
	monthlyRanking,
	syncProgress,
	type NewCompletion,
	type ProgressRow,
	type WeekChallenge,
	type WeekWithChallenges
} from './data.js';
import { PODIUM_SIZE } from './engine.js';
import {
	renderBoardImage,
	renderPersonalImage,
	renderPodiumImage,
	renderRankingImage,
	type BoardData,
	type PersonalData,
	type PodiumData,
	type RankingData
} from './render.js';
import { formatDayMonth, formatMonthYear, monthRange, monthRangeFromKey } from './time.js';

type ChallengeConfig = Scalars<Models.public_ChallengeConfig>;
type RiotAccount = Scalars<Models.public_RiotAccount>;

const log = createLogger('challenges');

export const CHALLENGES_BUTTON_ID = 'challenges:me';
const RANKING_ROWS = 10;
/** Si en una pasada hay más anuncios que esto, se junta todo en un solo mensaje. */
const MAX_INDIVIDUAL_ANNOUNCEMENTS = 8;
/** Mínimo entre dos recálculos completos pedidos desde `/challenges`. */
const ON_DEMAND_COOLDOWN_MS = 60_000;

/* -------------------------------------------------------------------------- */
/*  Textos de los desafíos                                                     */
/* -------------------------------------------------------------------------- */

export function describeChallenge(challenge: WeekChallenge): { title: string; description: string } {
	const template = getTemplate(challenge.template);
	if (!template) return { title: 'Desafío', description: '' };
	const variant = { target: challenge.target, base: challenge.basePoints, threshold: challenge.params.threshold };
	return { title: template.title(challenge.params, variant), description: template.description(challenge.params, variant) };
}

/* -------------------------------------------------------------------------- */
/*  Datos de cada imagen                                                       */
/* -------------------------------------------------------------------------- */

interface Roster {
	accounts: RiotAccount[];
	byDiscord: Map<string, RiotAccount>;
	nameOf(discordId: string): string;
}

function makeRoster(guild: Guild, accounts: RiotAccount[]): Roster {
	const byDiscord = new Map(accounts.map((account) => [account.discordId, account]));
	return {
		accounts,
		byDiscord,
		nameOf: (discordId) => {
			const account = byDiscord.get(discordId);
			return cleanDisplayName(guild.members.cache.get(discordId)?.displayName ?? account?.gameName ?? 'Alguien', account?.gameName ?? 'Alguien');
		}
	};
}

function buildBoardData(guild: Guild, week: WeekWithChallenges, progress: readonly ProgressRow[], roster: Roster): BoardData {
	return {
		guildName: guild.name,
		weekStart: week.weekStart,
		weekEnd: week.weekEnd,
		participants: roster.accounts.length,
		challenges: week.challenges.map((challenge) => ({
			...describeChallenge(challenge),
			basePoints: challenge.basePoints,
			target: challenge.target,
			championKey: challenge.params.championKey,
			completedBy: progress.filter((row) => row.challengeId === challenge.id && row.completedAt !== null && roster.byDiscord.has(row.discordId)).length
		}))
	};
}

function buildPodiumData(guild: Guild, week: WeekWithChallenges, progress: readonly ProgressRow[], roster: Roster): PodiumData {
	return {
		guildName: guild.name,
		weekStart: week.weekStart,
		weekEnd: week.weekEnd,
		challenges: week.challenges.map((challenge) => {
			// Solo cuentan quienes siguen siendo miembros verificados; el orden se reacomoda sin ellos.
			const finishers = progress
				.filter((row) => row.challengeId === challenge.id && row.position !== null && roster.byDiscord.has(row.discordId))
				.sort((left, right) => left.position! - right.position!)
				.slice(0, PODIUM_SIZE);
			return {
				title: describeChallenge(challenge).title,
				basePoints: challenge.basePoints,
				finishers: finishers.map((row, index) => ({
					displayName: roster.nameOf(row.discordId),
					profileIconId: roster.byDiscord.get(row.discordId)?.profileIconId ?? 0,
					position: index + 1,
					bonus: row.points - challenge.basePoints
				}))
			};
		})
	};
}

async function buildRankingData(guild: Guild, roster: Roster, monthKey: string, final: boolean): Promise<RankingData> {
	const range = monthRangeFromKey(monthKey);
	const ranking = (await monthlyRanking(guild.id, range)).filter((row) => roster.byDiscord.has(row.discordId));
	const next = monthRange(new Date(range.end.getTime() + 3600_000));

	return {
		guildName: guild.name,
		monthLabel: formatMonthYear(range.start),
		resetLabel: final ? 'Mes cerrado' : `Se reinicia el ${formatDayMonth(next.start)}`,
		totalParticipants: ranking.length,
		final,
		entries: ranking.slice(0, RANKING_ROWS).map((row, index) => {
			const account = roster.byDiscord.get(row.discordId)!;
			return {
				position: index + 1,
				displayName: roster.nameOf(row.discordId),
				gameName: account.gameName,
				tagLine: account.tagLine,
				profileIconId: account.profileIconId ?? 0,
				points: row.points,
				completed: row.completed,
				podiums: row.podiums
			};
		})
	};
}

/* -------------------------------------------------------------------------- */
/*  Mensajes                                                                   */
/* -------------------------------------------------------------------------- */

function imageContainer(attachmentName: string, note: string, withButton: boolean): ContainerBuilder {
	const result = card()
		.addMediaGalleryComponents(new MediaGalleryBuilder().addItems(new MediaGalleryItemBuilder().setURL(`attachment://${attachmentName}`)))
		.addTextDisplayComponents(text(note));

	if (withButton) {
		result.addActionRowComponents(new ActionRowBuilder<ButtonBuilder>().addComponents(new ButtonBuilder().setCustomId(CHALLENGES_BUTTON_ID).setLabel('Ver mi progreso').setStyle(ButtonStyle.Secondary)));
	}
	return result;
}

function imagePayload(image: Buffer, prefix: string, note: string, withButton: boolean, description: string) {
	const name = `${prefix}-${Date.now()}.png`;
	return {
		components: [imageContainer(name, note, withButton)],
		files: [new AttachmentBuilder(image, { name, description })],
		flags: MessageFlags.IsComponentsV2 as const
	};
}

/** Edita el mensaje si existe; si no, publica uno nuevo. Devuelve el ID que quedó vigente, o `null` si no se pudo. */
async function upsertMessage(guild: Guild, channelId: string, messageId: string | null, payload: ReturnType<typeof imagePayload>): Promise<string | null> {
	const channel = await guild.channels.fetch(channelId).catch(() => null);
	if (!channel || !channel.isTextBased() || channel.isDMBased()) return null;

	if (messageId) {
		const existing = await channel.messages.fetch(messageId).catch(() => null);
		if (existing) {
			await existing.edit({ ...payload, attachments: [], allowedMentions: { parse: [] } });
			return existing.id;
		}
	}

	const sent = await channel.send({ ...payload, allowedMentions: { parse: [] } });
	return sent.id;
}

async function sendText(guild: Guild, channelId: string, content: string): Promise<void> {
	const channel = await guild.channels.fetch(channelId).catch(() => null);
	if (!channel || !channel.isTextBased() || channel.isDMBased()) return;
	await channel.send({ content, allowedMentions: { parse: [] } }).catch((error) => log.warn(`No pude enviar el aviso en ${channelId}: ${String(error)}`));
}

/* -------------------------------------------------------------------------- */
/*  Actualización de un servidor                                               */
/* -------------------------------------------------------------------------- */

/** Lo último que se dibujó en cada mensaje, para no volver a subir la misma imagen. */
const lastRendered = new Map<string, string>();
const lastEvaluated = new Map<string, number>();

function fingerprint(data: unknown): string {
	return createHash('md5')
		.update(JSON.stringify(data, (_key, value) => (value instanceof Date ? value.toISOString() : value)))
		.digest('hex');
}

export interface RefreshSummary {
	completions: number;
	announced: number;
	updatedMessages: number;
}

/** Evalúa el avance de todos y actualiza las tres imágenes del servidor. Devuelve `null` si los challenges no están activos. */
export async function refreshGuildChallenges(guild: Guild, options: { force?: boolean; now?: Date } = {}): Promise<RefreshSummary | null> {
	const { prisma } = container;
	const now = options.now ?? new Date();

	const found = await prisma.orm.public.ChallengeConfig.where({ guildId: guild.id }).first();
	if (!found?.enabled || !found.channelId) return null;
	let config: ChallengeConfig = found;
	const channelId = found.channelId;

	const week = await ensureWeek(guild.id, now);
	const accounts = await loadGuildAccounts(guild);
	const roster = makeRoster(guild, accounts);
	const pending = await syncProgress(week, accounts, await loadWeekMatches(accounts, week));
	lastEvaluated.set(guild.id, Date.now());

	const progress = await loadWeekProgress(week);
	const rankingChannelId = config.rankingChannelId ?? channelId;
	const month = monthRange(now);
	let updatedMessages = 0;

	// --- Avisos de cambio de semana y de mes (la primera vez solo se anota dónde estamos, sin avisar nada)
	const firstWeek = config.announcedWeekStart === null;
	const newWeek = !firstWeek && config.announcedWeekStart!.getTime() !== week.weekStart.getTime();
	const newMonth = config.rankingMonth !== null && config.rankingMonth !== month.key;

	if (newMonth) {
		const previousKey = config.rankingMonth!;
		const finalData = await buildRankingData(guild, roster, previousKey, true);
		const image = await renderRankingImage(finalData);
		const winner = finalData.entries[0];
		const note = winner ? `${CustomEmoji.trophy} **${winner.displayName}** ganó ${formatMonthYear(monthRangeFromKey(previousKey).start)} con **${winner.points} pts**. ¡Gracias por participar!` : `Terminó ${formatMonthYear(monthRangeFromKey(previousKey).start)}.`;
		await upsertMessage(guild, rankingChannelId, null, imagePayload(image, 'ranking-final', note, false, 'Ranking final del mes')).catch((error) => log.warn(`No pude publicar el ranking final: ${String(error)}`));
	}

	config = (await prisma.orm.public.ChallengeConfig.where({ guildId: guild.id }).updateFirst({
		announcedWeekStart: week.weekStart,
		rankingMonth: month.key
	})) ?? config;

	// --- Imágenes
	const boardData = buildBoardData(guild, week, progress, roster);
	const podiumData = buildPodiumData(guild, week, progress, roster);
	const rankingData = await buildRankingData(guild, roster, month.key, false);

	const updates: Array<{ key: 'boardMessageId' | 'podiumMessageId' | 'rankingMessageId'; channelId: string; data: unknown; render: () => Promise<Buffer>; prefix: string; note: string; button: boolean; alt: string }> = [
		{ key: 'boardMessageId', channelId, data: boardData, render: () => renderBoardImage(boardData), prefix: 'challenges', note: '-# Se actualiza solo · Cada desafío da puntos y los primeros en completarlo suman bonus', button: true, alt: 'Challenges de la semana' },
		{ key: 'podiumMessageId', channelId, data: podiumData, render: () => renderPodiumImage(podiumData), prefix: 'podio', note: '-# Los 5 primeros de cada desafío ganan bonus · El orden sale de la hora en que terminó la partida', button: false, alt: 'Primeros en completar cada desafío' },
		{ key: 'rankingMessageId', channelId: rankingChannelId, data: rankingData, render: () => renderRankingImage(rankingData), prefix: 'ranking', note: '-# Los puntos de los challenges suman al ranking del mes · Se reinicia todos los meses', button: false, alt: 'Ranking mensual' }
	];

	for (const update of updates) {
		const cacheKey = `${guild.id}:${update.key}`;
		const hash = fingerprint(update.data);
		const currentId: string | null = config[update.key];
		if (!options.force && currentId && lastRendered.get(cacheKey) === hash) continue;

		try {
			const image = await update.render();
			const id = await upsertMessage(guild, update.channelId, currentId, imagePayload(image, update.prefix, update.note, update.button, update.alt));
			if (id) {
				lastRendered.set(cacheKey, hash);
				updatedMessages++;
				if (id !== currentId) config = (await prisma.orm.public.ChallengeConfig.where({ guildId: guild.id }).updateFirst({ [update.key]: id })) ?? config;
			}
		} catch (error) {
			log.warn(`No pude actualizar ${update.key} en ${guild.id}: ${String(error)}`);
		}
	}

	// --- Anuncios
	if (newWeek) {
		const link = config.boardMessageId ? ` https://discord.com/channels/${guild.id}/${channelId}/${config.boardMessageId}` : '';
		await sendText(guild, channelId, `${CustomEmoji.calendar} **¡Arrancó una nueva semana de challenges!** Hay ${week.challenges.length} desafíos nuevos: los primeros en completar cada uno se llevan bonus.${link}`);
	}

	const announced = await announceCompletions(guild, channelId, week, pending, roster);

	return { completions: pending.length, announced, updatedMessages };
}

async function announceCompletions(guild: Guild, channelId: string, week: WeekWithChallenges, pending: readonly NewCompletion[], roster: Roster): Promise<number> {
	if (pending.length === 0) return 0;

	const titles = new Map(week.challenges.map((challenge) => [challenge.id, describeChallenge(challenge).title]));
	const worthy = pending.filter((completion) => completion.position >= 1 && completion.position <= PODIUM_SIZE && roster.byDiscord.has(completion.discordId));

	if (worthy.length > MAX_INDIVIDUAL_ANNOUNCEMENTS) {
		await sendText(guild, channelId, `${CustomEmoji.flag} Hubo **${worthy.length}** nuevos puestos con bonus en los challenges. Mirá el podio para ver quiénes fueron.`);
	} else {
		for (const completion of worthy) {
			await sendText(guild, channelId, `${CustomEmoji.flag} **${roster.nameOf(completion.discordId)}** completó **${titles.get(completion.challengeId) ?? 'un desafío'}** y fue **${completion.position}º** · +${completion.points} pts`);
		}
	}

	await markAnnounced(pending.map((completion) => completion.progressId));
	return worthy.length;
}

/** Actualiza todos los servidores con challenges activos. La usa el job que corre cada 10 minutos. */
export async function refreshAllChallenges(): Promise<string> {
	const configs = await container.prisma.orm.public.ChallengeConfig
		.where({ enabled: true })
		.where((config) => config.channelId.isNotNull())
		.all();
	let refreshed = 0;
	let completions = 0;

	for (const config of configs) {
		const guild = container.client.guilds.cache.get(config.guildId);
		if (!guild) continue;
		try {
			const summary = await refreshGuildChallenges(guild);
			if (summary) {
				refreshed++;
				completions += summary.completions;
			}
		} catch (error) {
			log.warn(`No pude actualizar los challenges de ${config.guildId}: ${String(error)}`);
		}
	}

	return `${refreshed} servidores, ${completions} finalizaciones nuevas`;
}

/* -------------------------------------------------------------------------- */
/*  Tu progreso                                                                */
/* -------------------------------------------------------------------------- */

export type PersonalResult = { kind: 'image'; image: Buffer } | { kind: 'disabled' } | { kind: 'not-verified' };

export async function renderPersonalProgress(guild: Guild, discordId: string, now: Date = new Date()): Promise<PersonalResult> {
	const { prisma } = container;
	const config = await prisma.orm.public.ChallengeConfig.where({ guildId: guild.id }).first();
	if (!config?.enabled) return { kind: 'disabled' };

	const week = await ensureWeek(guild.id, now);
	const accounts = await loadGuildAccounts(guild);
	const roster = makeRoster(guild, accounts);
	const account = roster.byDiscord.get(discordId);
	if (!account) return { kind: 'not-verified' };

	// Se recalcula con lo último que guardó el bot, salvo que ya se hizo hace poco.
	if (Date.now() - (lastEvaluated.get(guild.id) ?? 0) > ON_DEMAND_COOLDOWN_MS) {
		await syncProgress(week, accounts, await loadWeekMatches(accounts, week));
		lastEvaluated.set(guild.id, Date.now());
	}

	const progress = await loadWeekProgress(week);
	const month = monthRange(now);
	const ranking = (await monthlyRanking(guild.id, month)).filter((row) => roster.byDiscord.has(row.discordId));
	const position = ranking.findIndex((row) => row.discordId === discordId);

	const mine = new Map(progress.filter((row) => row.discordId === discordId).map((row) => [row.challengeId, row]));
	const data: PersonalData = {
		displayName: roster.nameOf(discordId),
		gameName: account.gameName,
		tagLine: account.tagLine,
		profileIconId: account.profileIconId ?? 0,
		weekStart: week.weekStart,
		weekEnd: week.weekEnd,
		monthLabel: formatMonthYear(month.start),
		monthPoints: position >= 0 ? ranking[position]!.points : 0,
		monthPosition: position >= 0 ? position + 1 : null,
		monthParticipants: ranking.length,
		weekPoints: [...mine.values()].reduce((total, row) => total + row.points, 0),
		challenges: week.challenges.map((challenge) => {
			const row = mine.get(challenge.id);
			return {
				...describeChallenge(challenge),
				basePoints: challenge.basePoints,
				target: challenge.target,
				progress: row?.progress ?? 0,
				completed: row?.completedAt != null,
				position: row?.position ?? null,
				points: row?.points ?? 0,
				championKey: challenge.params.championKey
			};
		}),
		now
	};

	return { kind: 'image', image: await renderPersonalImage(data) };
}

/* -------------------------------------------------------------------------- */
/*  Administración                                                             */
/* -------------------------------------------------------------------------- */

export interface ChallengeStatus {
	enabled: boolean;
	channelId: string | null;
	rankingChannelId: string | null;
	weekStart: Date;
	weekEnd: Date;
	challenges: number;
	completions: number;
	participants: number;
}

export async function getChallengeStatus(guild: Guild, now: Date = new Date()): Promise<ChallengeStatus | null> {
	const config = await container.prisma.orm.public.ChallengeConfig.where({ guildId: guild.id }).first();
	if (!config) return null;

	const week = await ensureWeek(guild.id, now);
	const progress = await loadWeekProgress(week);
	return {
		enabled: config.enabled,
		channelId: config.channelId,
		rankingChannelId: config.rankingChannelId,
		weekStart: week.weekStart,
		weekEnd: week.weekEnd,
		challenges: week.challenges.length,
		completions: progress.filter((row) => row.completedAt !== null).length,
		participants: new Set(progress.map((row) => row.discordId)).size
	};
}

/** Cambia los desafíos de la semana. Solo se puede si todavía nadie completó ninguno. */
export async function regenerateWeek(guild: Guild, now: Date = new Date()): Promise<'regenerated' | 'has-completions'> {
	const { prisma } = container;
	const week = await ensureWeek(guild.id, now);
	const progress = await loadWeekProgress(week);
	if (progress.some((row) => row.completedAt !== null)) return 'has-completions';

	await prisma.orm.public.ChallengeWeek.where({ id: week.id }).deleteFirst();
	lastRendered.delete(`${guild.id}:boardMessageId`);
	lastRendered.delete(`${guild.id}:podiumMessageId`);
	return 'regenerated';
}
