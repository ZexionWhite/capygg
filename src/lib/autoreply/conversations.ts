import { AUTOREPLY } from './config.js';
import { ShuffleBag } from './cooldowns.js';
import { normalize } from './normalize.js';
import { POOLS } from './responses.js';

type BaitPool = 'baitSetup' | 'baitFollowup' | 'baitSuccess' | 'baitMiss';

interface PendingBait {
	guildId: string;
	expiresAt: number;
}

export interface BaitSequence {
	setup: string;
	followup: string;
}

const pending = new Map<string, PendingBait>();
const bags = new Map<BaitPool, ShuffleBag<string>>();

function pick(pool: BaitPool): string {
	let bag = bags.get(pool);
	if (!bag) {
		bag = new ShuffleBag(POOLS[pool]);
		bags.set(pool, bag);
	}
	return bag.next() ?? '';
}

function prune(now: number): void {
	for (const [channelId, bait] of pending) {
		if (bait.expiresAt <= now) pending.delete(channelId);
	}

	while (pending.size > AUTOREPLY.conversationMaxPending) {
		const oldest = pending.keys().next().value as string | undefined;
		if (!oldest) break;
		pending.delete(oldest);
	}
}

/** Prepara dos mensajes consecutivos; el estado se arma al enviar el segundo. */
export function createBaitSequence(): BaitSequence {
	return { setup: pick('baitSetup'), followup: pick('baitFollowup') };
}

/** Registra que el canal tiene un bait esperando respuesta. */
export function armBait(channelId: string, guildId: string, now = Date.now()): void {
	prune(now);
	pending.delete(channelId);
	pending.set(channelId, { guildId, expiresAt: now + AUTOREPLY.baitWindowMs });
	prune(now);
}

function isAffirmative(text: string): boolean {
	return /^(?:si+|obvio(?: que si)?|de una|dale|claro|presente|aca|yes|por supuesto)(?:\b|$)/.test(text);
}

/** Consume el primer mensaje humano posterior al bait. No interpreta sí/no fuera de esa ventana. */
export function consumeBaitReply(channelId: string, content: string, now = Date.now()): string | null {
	prune(now);
	const bait = pending.get(channelId);
	if (!bait) return null;

	pending.delete(channelId);
	const normalized = normalize(content.slice(0, AUTOREPLY.maxContentLength));
	return pick(isAffirmative(normalized) ? 'baitSuccess' : 'baitMiss');
}

export function hasPendingBait(channelId: string, now = Date.now()): boolean {
	prune(now);
	return pending.has(channelId);
}

export function clearGuildBaits(guildId: string): void {
	for (const [channelId, bait] of pending) {
		if (bait.guildId === guildId) pending.delete(channelId);
	}
}

/** Cancela una secuencia si Discord no pudo entregar el remate. */
export function cancelBait(channelId: string): void {
	pending.delete(channelId);
}
