import { AUTOREPLY } from './config.js';
import { normalize } from './normalize.js';
import { ShuffleBag } from './cooldowns.js';
import { ADDRESSED_CHANCE, ADDRESSED_IMAGE_CHANCE, ADDRESSED_INSULT, ADDRESSED_INSULT_STRONG, ADDRESSED_THANKS, RULES, type MediaKind } from './rules.js';
import { POOLS, type PoolName } from './responses.js';
import { formatMinutes, INSULT_TIMEOUT, randomTimeoutMinutes } from './timeouts.js';

/** `mention`: lo mencionan o le responden. `named`: solo escriben su nombre. `null`: no es con él. */
export type Addressing = 'mention' | 'named' | null;

export interface DecideInput {
	content: string;
	addressing: Addressing;
	/** Si todavía se puede hacer un comentario "porque sí" en este canal. */
	allowAmbient: boolean;
	userName: string;
	/**
	 * Si a esta persona se le puede hacer timeout ahora: el servidor lo tiene activado, el bot tiene permiso y jerarquía,
	 * no es admin ni dueño, no está ya aislada y no se llegó al tope por hora. Sin esto nunca se decide un timeout.
	 */
	canTimeout?: boolean;
	rng?: () => number;
}

export interface Decision {
	kind: 'keyword' | 'addressed' | 'ambient';
	ruleId: string;
	/** `null` si va solo la imagen. */
	text: string | null;
	media: MediaKind | null;
	/** Si iba solo la imagen y no se encuentra ninguna, esto devuelve una frase para no quedarse callado. */
	fallbackText: (() => string) | null;
	/** Si está, además de contestar hay que aislar (timeout) a la persona esta cantidad de minutos. */
	timeoutMinutes?: number;
	/** Respuesta común para usar si el timeout falla (así no se anuncia un castigo que no pasó). */
	onTimeoutFailure?: () => string;
}

const bags = new Map<PoolName, ShuffleBag<string>>();

function pick(pool: PoolName, rng: () => number): string {
	let bag = bags.get(pool);
	if (!bag) {
		bag = new ShuffleBag(POOLS[pool]);
		bags.set(pool, bag);
	}
	return bag.next(rng) ?? '';
}

function fill(template: string, userName: string, time = ''): string {
	return template.replaceAll('{user}', userName).replaceAll('{time}', time);
}

function build(
	kind: Decision['kind'],
	ruleId: string,
	pool: PoolName,
	image: { kind: MediaKind; chance: number } | undefined,
	input: DecideInput,
	rng: () => number
): Decision {
	if (image && rng() < image.chance) {
		// Con imagen, a veces va con texto y a veces sola (y si va sola no se gasta una frase del pool, salvo que haga falta).
		if (rng() < 0.5) return { kind, ruleId, text: fill(pick(pool, rng), input.userName), media: image.kind, fallbackText: null };
		return { kind, ruleId, text: null, media: image.kind, fallbackText: () => fill(pick(pool, rng), input.userName) };
	}
	return { kind, ruleId, text: fill(pick(pool, rng), input.userName), media: null, fallbackText: null };
}

function buildTimeout(input: DecideInput, rng: () => number): Decision {
	const minutes = randomTimeoutMinutes(rng);

	return {
		kind: 'addressed',
		ruleId: 'addressed-insult-timeout',
		text: fill(pick('addressedInsultTimeout', rng), input.userName, formatMinutes(minutes)),
		media: null,
		fallbackText: null,
		timeoutMinutes: minutes,
		onTimeoutFailure: () => fill(pick('addressedInsult', rng), input.userName)
	};
}

/**
 * Decide si el bot contesta un mensaje y con qué. No tiene efectos secundarios (los cooldowns y el envío
 * son del listener), así que se puede probar solo con un `rng` fijo.
 */
export function decide(input: DecideInput): Decision | null {
	const rng = input.rng ?? Math.random;
	const text = normalize(input.content.slice(0, AUTOREPLY.maxContentLength));
	if (!text) return null;

	if (input.addressing) {
		const chances = ADDRESSED_CHANCE[input.addressing];
		const image = { kind: 'meme' as const, chance: ADDRESSED_IMAGE_CHANCE };

		const strongInsult = ADDRESSED_INSULT_STRONG.test(text);

		if (strongInsult || ADDRESSED_INSULT.test(text)) {
			// Un insulto de verdad, dirigido al bot: a veces en lugar de contestar se lo manda a pensar un rato.
			if (input.canTimeout && strongInsult) {
				const chance = input.addressing === 'mention' ? INSULT_TIMEOUT.mentionChance : INSULT_TIMEOUT.namedChance;
				if (rng() < chance) return buildTimeout(input, rng);
			}

			return rng() < chances.insult ? build('addressed', 'addressed-insult', 'addressedInsult', undefined, input, rng) : null;
		}
		if (ADDRESSED_THANKS.test(text))
			return rng() < chances.thanks ? build('addressed', 'addressed-thanks', 'addressedThanks', undefined, input, rng) : null;

		// Primero se busca el tema: una pregunta sobre LoL o programación merece una respuesta contextual,
		// no una frase genérica solo porque termina en signo de pregunta.
		const topical = RULES.find((rule) => rule.matches.test(text));
		if (topical && rng() < Math.max(topical.chance, chances.generic))
			return build('addressed', topical.id, topical.pool, topical.image, input, rng);

		if (text.includes('?'))
			return rng() < chances.question ? build('addressed', 'addressed-question', 'addressedQuestion', undefined, input, rng) : null;

		return rng() < chances.generic ? build('addressed', 'addressed-generic', 'addressedGeneric', image, input, rng) : null;
	}

	for (const rule of RULES) {
		if (!rule.matches.test(text)) continue;
		// Se tira un solo dado por mensaje: si pierde, no se prueba con otra regla.
		return rng() < rule.chance ? build('keyword', rule.id, rule.pool, rule.image, input, rng) : null;
	}

	if (input.allowAmbient && text.length >= AUTOREPLY.ambientMinLength && rng() < AUTOREPLY.ambientChance) {
		return build('ambient', 'ambient', 'ambient', { kind: 'meme', chance: AUTOREPLY.ambientImageChance }, input, rng);
	}

	return null;
}
