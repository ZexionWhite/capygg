import { AI } from './config.js';

/**
 * Cuándo vale la pena que el bot lea un mensaje en el que nadie lo mencionó. No es "escuchar todo el servidor": solo se
 * evalúan los mensajes de un canal donde el bot venía hablando hace pocos minutos, y solo de quienes participan de esa
 * charla o la siguen de cerca. Las reglas deciden SI mirar; el modelo decide si le toca hablar (o responde en silencio).
 */
interface ChannelState {
	since: number;
	until: number;
	/** Quiénes charlaron con el bot en esta ventana. */
	participants: Set<string>;
	lastParticipantAt: number;
	lastEvaluatedAt: number;
}

const channels = new Map<string, ChannelState>();
const guildEvaluations = new Map<string, number[]>();

function prune(now: number): void {
	for (const [id, state] of channels) if (state.until <= now) channels.delete(id);
}

/** El bot habló en el canal con estas personas: la charla queda abierta y se extiende (hasta un máximo). */
export function markEngaged(channelId: string, userIds: readonly string[], now = Date.now()): void {
	prune(now);
	const { windowMs, extendMs, maxMs } = AI.engagement;
	const state = channels.get(channelId) ?? { since: now, until: now + windowMs, participants: new Set<string>(), lastParticipantAt: now, lastEvaluatedAt: 0 };

	for (const id of userIds) state.participants.add(id);
	state.lastParticipantAt = now;
	state.until = Math.min(state.since + maxMs, Math.max(state.until, now + extendMs));
	channels.set(channelId, state);
}

export interface EngagementInput {
	channelId: string;
	guildId: string;
	authorId: string;
	content: string;
	/** IDs mencionados en el mensaje. */
	mentionedIds: readonly string[];
	now?: number;
}

/** `true` si este mensaje merece una evaluación del modelo. Si dice que sí, ya anota la evaluación (intervalo y tope por hora). */
export function shouldEvaluate(input: EngagementInput): boolean {
	const now = input.now ?? Date.now();
	prune(now);

	const state = channels.get(input.channelId);
	if (!state || state.until <= now) return false;

	// Mensajes vacíos, solo links o comandos de otros bots no son charla.
	const text = input.content.replace(/https?:\/\/\S+|<[@#&!]?\d+>|<a?:\w+:\d+>/g, '').trim();
	if (text.length < 3 || /^[!/.$?]\S/.test(text)) return false;

	if (now - state.lastEvaluatedAt < AI.engagement.minGapMs) return false;

	// Participa de la charla: ya habló con el bot, le mencionan a alguien que sí, o llega pegado al último mensaje de un participante.
	const inConversation = state.participants.has(input.authorId) || input.mentionedIds.some((id) => state.participants.has(id)) || now - state.lastParticipantAt <= AI.engagement.flowGapMs;
	if (!inConversation) return false;

	const recent = (guildEvaluations.get(input.guildId) ?? []).filter((at) => now - at < 3_600_000);
	if (recent.length >= AI.engagement.guildHourlyCap) return false;

	recent.push(now);
	guildEvaluations.set(input.guildId, recent);
	state.lastEvaluatedAt = now;
	return true;
}

/** Para las pruebas. */
export function resetEngagement(): void {
	channels.clear();
	guildEvaluations.clear();
}
