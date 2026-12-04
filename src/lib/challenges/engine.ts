import { TEMPLATES, getTemplate, type TemplateDefinition, type Variant } from './catalog.js';
import type { ChallengeMatch, ChallengeParams, ChallengeSpec, ChampionRef, EvalContext, EvalResult } from './types.js';
import { LANE_ORDER } from '../profile/stats.js';

/** Bonus por orden de llegada a cada desafío: 1º, 2º, 3º y 4º/5º. Del 6º en adelante no hay bonus. */
export const BONUS_BY_POSITION: readonly number[] = [4, 3, 2, 1, 1];
export const PODIUM_SIZE = BONUS_BY_POSITION.length;
/** Puntos base de cada uno de los cinco desafíos de la semana. */
export const WEEK_BASE_POINTS: readonly number[] = [1, 2, 3, 4, 5];

/* -------------------------------------------------------------------------- */
/*  Generador de la semana                                                     */
/* -------------------------------------------------------------------------- */

/** Generador pseudoaleatorio con semilla, para poder repetir una semana en las pruebas. */
export function seededRandom(seed: number): () => number {
	let state = seed >>> 0;
	return () => {
		state = (state + 0x6d2b79f5) >>> 0;
		let t = state;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

function pick<T>(items: readonly T[], random: () => number): T {
	return items[Math.floor(random() * items.length)]!;
}

export interface GenerateOptions {
	/** Desafíos de la semana anterior: se evita repetirlos. */
	previousTemplates?: ReadonlySet<string>;
	/** Campeones entre los que elegir (los de la rotación gratuita). */
	champions: readonly ChampionRef[];
	random?: () => number;
}

/**
 * Arma los cinco desafíos de la semana: uno por cada valor de puntos base (1 a 5), sin repetir el tipo
 * dentro de la semana y evitando los de la semana anterior.
 */
export function generateWeek({ previousTemplates = new Set(), champions, random = Math.random }: GenerateOptions): ChallengeSpec[] {
	const used = new Set<string>();
	const specs: ChallengeSpec[] = [];

	// Arena es un solo tipo de desafío por semana.
	const family = (key: string) => (key.startsWith('ARENA_') ? 'ARENA' : key);

	WEEK_BASE_POINTS.forEach((base, index) => {
		const candidates: Array<{ template: TemplateDefinition; variant: Variant }> = [];
		for (const template of TEMPLATES) {
			if (used.has(family(template.key))) continue;
			if (template.needsChampion && champions.length === 0) continue;
			for (const variant of template.variants) if (variant.base === base) candidates.push({ template, variant });
		}

		const fresh = candidates.filter(({ template }) => !previousTemplates.has(template.key));
		const { template, variant } = pick(fresh.length > 0 ? fresh : candidates, random);
		used.add(family(template.key));

		const params: ChallengeParams = {};
		if (template.needsChampion) {
			const champion = pick(champions, random);
			params.championId = champion.id;
			params.championKey = champion.key;
			params.championName = champion.name;
		}
		if (template.needsRole) params.role = pick(LANE_ORDER, random);
		if (variant.threshold !== undefined) params.threshold = variant.threshold;

		specs.push({ slot: index + 1, template: template.key, params, target: variant.target, basePoints: base });
	});

	return specs;
}

/* -------------------------------------------------------------------------- */
/*  Evaluación                                                                 */
/* -------------------------------------------------------------------------- */

export interface ChallengeRef {
	template: string;
	params: ChallengeParams;
	target: number;
}

/** Avance de una persona en un desafío, a partir de sus partidas de la semana (en orden de fin de partida). */
export function evaluateChallenge(challenge: ChallengeRef, matches: readonly ChallengeMatch[], context: EvalContext): EvalResult {
	const template = getTemplate(challenge.template);
	if (!template) return { progress: 0, completedAt: null, completedMatchId: null };

	const ordered = [...matches].sort((left, right) => left.endedAt.getTime() - right.endedAt.getTime() || left.matchId.localeCompare(right.matchId));
	return template.evaluate(ordered, challenge.target, challenge.params, context);
}

export interface Completion {
	discordId: string;
	completedAt: Date;
	matchId: string;
}

export interface Placement {
	discordId: string;
	position: number;
	bonus: number;
}

/** Orden de llegada a un desafío. Gana quien terminó antes la partida; a igual hora, por ID de partida. */
export function assignPositions(completions: readonly Completion[]): Placement[] {
	return [...completions]
		.sort((left, right) => left.completedAt.getTime() - right.completedAt.getTime() || left.matchId.localeCompare(right.matchId) || left.discordId.localeCompare(right.discordId))
		.map((completion, index) => ({ discordId: completion.discordId, position: index + 1, bonus: BONUS_BY_POSITION[index] ?? 0 }));
}
