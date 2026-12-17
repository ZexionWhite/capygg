import { container } from '@sapphire/framework';

const MAX_NOTES_PER_GUILD = 30;
const MAX_NOTE_CHARS = 220;
const FEEDBACK_KEEP_MS = 60 * 24 * 60 * 60_000;
const SAMPLE_WINDOW_MS = 45 * 24 * 60 * 60_000;

/* ----------------------------- exclusión ---------------------------------- */

const optedOut = new Set<string>();
let optOutsLoaded: Promise<void> | null = null;

function loadOptOuts(): Promise<void> {
	optOutsLoaded ??= container.prisma.aiOptOut
		.findMany({ select: { discordId: true } })
		.then((rows: Array<{ discordId: string }>) => {
			for (const row of rows) optedOut.add(row.discordId);
		})
		.catch((error: unknown) => {
			optOutsLoaded = null;
			container.logger.warn('No pude leer las exclusiones de la IA.', error);
		});
	return optOutsLoaded;
}

/** Las personas excluidas no entran al contexto de la IA ni reciben respuestas de ella (se les contesta con las reglas de siempre). */
export async function isOptedOut(discordId: string): Promise<boolean> {
	await loadOptOuts();
	return optedOut.has(discordId);
}

export async function setOptOut(discordId: string, value: boolean): Promise<void> {
	if (value) await container.prisma.aiOptOut.upsert({ where: { discordId }, create: { discordId }, update: {} });
	else await container.prisma.aiOptOut.deleteMany({ where: { discordId } });

	await loadOptOuts();
	if (value) optedOut.add(discordId);
	else optedOut.delete(discordId);
}

/* ------------------------------- notas ------------------------------------ */

export interface AiNoteRow {
	id: number;
	text: string;
}

export async function getNotes(guildId: string, limit = 12): Promise<AiNoteRow[]> {
	return container.prisma.aiNote.findMany({ where: { guildId }, orderBy: { id: 'desc' }, take: limit, select: { id: true, text: true } });
}

export type AddNoteResult = { ok: true; note: AiNoteRow } | { ok: false; reason: 'empty' | 'limit' };

export async function addNote(guildId: string, rawText: string, createdBy: string): Promise<AddNoteResult> {
	const text = rawText.replace(/\s+/g, ' ').trim().slice(0, MAX_NOTE_CHARS);
	if (text.length < 3) return { ok: false, reason: 'empty' };
	if ((await container.prisma.aiNote.count({ where: { guildId } })) >= MAX_NOTES_PER_GUILD) return { ok: false, reason: 'limit' };

	const note = await container.prisma.aiNote.create({ data: { guildId, text, createdBy }, select: { id: true, text: true } });
	return { ok: true, note };
}

export async function deleteNote(guildId: string, id: number): Promise<boolean> {
	return (await container.prisma.aiNote.deleteMany({ where: { guildId, id } })).count > 0;
}

/* --------------------- feedback por reacciones ---------------------------- */

/** Qué tan bien o mal cae cada reacción a un mensaje del bot. El resto de los emojis no cuenta. */
const POSITIVE_REACTIONS = new Set(['😂', '🤣', '💀', '😭', '😆', '😹', '👍', '🔥', '💯', '❤️', '😍', '👏']);
const NEGATIVE_REACTIONS = new Set(['👎', '🙄', '😐', '🥱', '😒']);

export function reactionScore(emojiName: string | null | undefined): number {
	const name = emojiName ?? '';
	return POSITIVE_REACTIONS.has(name) ? 1 : NEGATIVE_REACTIONS.has(name) ? -1 : 0;
}

/** Guarda un mensaje de la IA para ver cómo cae. Solo se guarda lo que escribió el bot, nunca lo de los usuarios. */
export async function recordAiMessage(messageId: string, guildId: string, text: string): Promise<void> {
	await container.prisma.aiFeedback.upsert({ where: { messageId }, create: { messageId, guildId, text: text.slice(0, 400) }, update: {} });

	// Limpieza ocasional de lo viejo.
	if (Math.random() < 0.05) {
		await container.prisma.aiFeedback.deleteMany({ where: { createdAt: { lt: new Date(Date.now() - FEEDBACK_KEEP_MS) } } }).catch(() => null);
	}
}

/** Suma (o resta) puntos a un mensaje de la IA. Devuelve `false` si ese mensaje no era de la IA. */
export async function addFeedback(messageId: string, delta: number): Promise<boolean> {
	const updated = await container.prisma.aiFeedback.updateMany({ where: { messageId }, data: { score: { increment: delta } } });
	return updated.count > 0;
}

export interface FeedbackSamples {
	liked: string[];
	disliked: string[];
}

/** Lo que más gustó y lo que peor cayó en este servidor, para que el bot ajuste el tono. */
export async function feedbackSamples(guildId: string, likedCount = 5, dislikedCount = 3): Promise<FeedbackSamples> {
	const since = new Date(Date.now() - SAMPLE_WINDOW_MS);
	const [liked, disliked] = await Promise.all([
		container.prisma.aiFeedback.findMany({ where: { guildId, createdAt: { gte: since }, score: { gte: 2 } }, orderBy: { score: 'desc' }, take: likedCount, select: { text: true } }),
		container.prisma.aiFeedback.findMany({ where: { guildId, createdAt: { gte: since }, score: { lte: -1 } }, orderBy: { score: 'asc' }, take: dislikedCount, select: { text: true } })
	]);
	return { liked: liked.map((row: { text: string }) => row.text), disliked: disliked.map((row: { text: string }) => row.text) };
}
