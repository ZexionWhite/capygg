import { container } from '@sapphire/framework';
import { and } from '@prisma/orm-postgres/orm-client';
import { SR_QUEUE_IDS } from '../profile/stats.js';

/**
 * La API de partida en vivo (Spectator-V5) no informa la línea de cada jugador. Se estima por equipo con lo que sí se sabe:
 *  - quién lleva Smite (es el jungla, casi sin excepciones),
 *  - en qué línea suele jugarse cada campeón según las partidas que el bot ya guardó (y, si no hay datos, según sus clases de Data Dragon),
 *  - en qué línea suele jugar cada persona, si el bot la vio en partidas guardadas.
 * Se prueban las 120 asignaciones posibles de las 5 líneas y se queda con la más probable.
 */
export const POSITIONS = ['TOP', 'JUNGLE', 'MIDDLE', 'BOTTOM', 'UTILITY'] as const;
export type Position = (typeof POSITIONS)[number];
export type PositionCounts = Partial<Record<Position, number>>;

const SMITE_SPELL_ID = 11;
const PRIORS_TTL_MS = 30 * 60_000;
/** Cuánto pesa la clase del campeón frente a las partidas guardadas (equivale a esta cantidad de partidas). */
const TAG_PRIOR_WEIGHT = 6;
/** Penalización (en log-probabilidad) por romper la regla del Smite. */
const SMITE_PENALTY = 6;

export function hasSmite(participant: { spell1Id?: number; spell2Id?: number }): boolean {
	return participant.spell1Id === SMITE_SPELL_ID || participant.spell2Id === SMITE_SPELL_ID;
}

/** `true` si la línea que figura en la base es una de las 5 de la grieta. */
function isPosition(value: string | null): value is Position {
	return value !== null && (POSITIONS as readonly string[]).includes(value);
}

/* -------------------------------------------------------------------------- */
/*  Datos guardados                                                            */
/* -------------------------------------------------------------------------- */

let championCache: { at: number; counts: Promise<Map<number, PositionCounts>> } | null = null;

/** Cuántas veces se vio cada campeón en cada línea en las partidas de grieta guardadas. Se reutiliza 30 min. */
export function loadChampionPositionCounts(): Promise<Map<number, PositionCounts>> {
	if (championCache && Date.now() - championCache.at < PRIORS_TTL_MS) return championCache.counts;

	const counts = container.prisma.orm.public.MatchParticipant
		.where((participant) =>
			and(participant.teamPosition.in([...POSITIONS]), participant.match.some((match) => match.queueId.in([...SR_QUEUE_IDS])))
		)
		.groupBy('championId', 'teamPosition')
		.aggregate((aggregate) => ({ count: aggregate.count() }))
		.then((rows) => {
			const byChampion = new Map<number, PositionCounts>();
			for (const row of rows) {
				if (!isPosition(row.teamPosition)) continue;
				const entry = byChampion.get(row.championId) ?? {};
				entry[row.teamPosition] = row.count;
				byChampion.set(row.championId, entry);
			}
			return byChampion;
		})
		.catch((error: unknown) => {
			// Un fallo de la base no debe romper /nowlive: se sigue solo con Smite y clases.
			championCache = null;
			container.logger.warn('No pude leer las líneas guardadas de los campeones.', error);
			return new Map<number, PositionCounts>();
		});

	championCache = { at: Date.now(), counts };
	return counts;
}

/** En qué línea jugó cada persona en las partidas de grieta guardadas. */
export async function loadPlayerPositionCounts(puuids: readonly string[]): Promise<Map<string, PositionCounts>> {
	const byPlayer = new Map<string, PositionCounts>();
	if (puuids.length === 0) return byPlayer;

	try {
		const rows = await container.prisma.orm.public.MatchParticipant
			.where((participant) =>
				and(
					participant.puuid.in([...puuids]),
					participant.teamPosition.in([...POSITIONS]),
					participant.match.some((match) => match.queueId.in([...SR_QUEUE_IDS]))
				)
			)
			.groupBy('puuid', 'teamPosition')
			.aggregate((aggregate) => ({ count: aggregate.count() }));

		for (const row of rows) {
			if (!isPosition(row.teamPosition)) continue;
			const entry = byPlayer.get(row.puuid) ?? {};
			entry[row.teamPosition] = row.count;
			byPlayer.set(row.puuid, entry);
		}
	} catch (error) {
		container.logger.warn('No pude leer las líneas guardadas de los jugadores.', error);
	}

	return byPlayer;
}

/* -------------------------------------------------------------------------- */
/*  Estimación                                                                 */
/* -------------------------------------------------------------------------- */

const UNIFORM: Record<Position, number> = { TOP: 0.2, JUNGLE: 0.2, MIDDLE: 0.2, BOTTOM: 0.2, UTILITY: 0.2 };

const TAG_PRIORS: Record<string, Record<Position, number>> = {
	Marksman: { TOP: 0.05, JUNGLE: 0.02, MIDDLE: 0.08, BOTTOM: 0.83, UTILITY: 0.02 },
	Support: { TOP: 0.05, JUNGLE: 0.03, MIDDLE: 0.1, BOTTOM: 0.07, UTILITY: 0.75 },
	Mage: { TOP: 0.08, JUNGLE: 0.04, MIDDLE: 0.58, BOTTOM: 0.08, UTILITY: 0.22 },
	Assassin: { TOP: 0.15, JUNGLE: 0.33, MIDDLE: 0.48, BOTTOM: 0.02, UTILITY: 0.02 },
	Fighter: { TOP: 0.5, JUNGLE: 0.33, MIDDLE: 0.13, BOTTOM: 0.02, UTILITY: 0.02 },
	Tank: { TOP: 0.38, JUNGLE: 0.3, MIDDLE: 0.02, BOTTOM: 0.02, UTILITY: 0.28 }
};

/** Distribución por línea según las clases de Data Dragon (la primera pesa más que la segunda). */
export function tagPrior(tags: readonly string[]): Record<Position, number> {
	const known = tags.map((tag) => TAG_PRIORS[tag]).filter((prior): prior is Record<Position, number> => Boolean(prior));
	if (known.length === 0) return UNIFORM;

	const weights = known.length === 1 ? [1] : [0.65, 0.35];
	const result = { TOP: 0, JUNGLE: 0, MIDDLE: 0, BOTTOM: 0, UTILITY: 0 } satisfies Record<Position, number>;
	known.slice(0, 2).forEach((prior, index) => {
		for (const position of POSITIONS) result[position] += prior[position] * weights[index]!;
	});
	return result;
}

export interface PositionCandidate {
	championId: number;
	smite: boolean;
	/** Líneas en las que se vio jugar a esta persona. */
	history?: PositionCounts;
}

export interface PositionKnowledge {
	champions: Map<number, PositionCounts>;
	tags: Map<number, string[]>;
}

function total(counts: PositionCounts | undefined): number {
	return POSITIONS.reduce((sum, position) => sum + (counts?.[position] ?? 0), 0);
}

function score(candidate: PositionCandidate, position: Position, knowledge: PositionKnowledge): number {
	const counts = knowledge.champions.get(candidate.championId);
	const prior = tagPrior(knowledge.tags.get(candidate.championId) ?? [])[position];
	const probability = ((counts?.[position] ?? 0) + TAG_PRIOR_WEIGHT * prior) / (total(counts) + TAG_PRIOR_WEIGHT);

	let value = Math.log(probability);

	// Lo que jugó esta persona: pesa más cuantas más partidas se vieron (hasta 15) y nunca decide sola.
	const games = total(candidate.history);
	if (games >= 3) {
		const share = ((candidate.history?.[position] ?? 0) + 0.5) / (games + 2.5);
		value += Math.min(1, games / 15) * 0.6 * Math.log(share * POSITIONS.length);
	}

	if (candidate.smite !== (position === 'JUNGLE')) value -= SMITE_PENALTY;
	return value;
}

/**
 * Línea de cada jugador de un equipo de 5, en el mismo orden en que vienen. Devuelve `[]` si el equipo no tiene 5 jugadores.
 */
export function assignTeamPositions(team: readonly PositionCandidate[], knowledge: PositionKnowledge): Position[] {
	if (team.length !== POSITIONS.length) return [];

	const scores = team.map((candidate) => POSITIONS.map((position) => score(candidate, position, knowledge)));

	let best: number[] = [];
	let bestScore = -Infinity;
	const used = new Set<number>();
	const current: number[] = [];

	const search = (index: number, running: number) => {
		if (index === team.length) {
			if (running > bestScore) {
				bestScore = running;
				best = [...current];
			}
			return;
		}

		for (let position = 0; position < POSITIONS.length; position++) {
			if (used.has(position)) continue;
			used.add(position);
			current.push(position);
			search(index + 1, running + scores[index]![position]!);
			current.pop();
			used.delete(position);
		}
	};
	search(0, 0);

	return best.map((position) => POSITIONS[position]!);
}
