import type { LaneKey } from '../profile/stats.js';
import type { DuoQueue, SeekRole } from './constants.js';
import { canDuo, ladderPosition, tierDistance, type DuoRank } from './duo-rules.js';

/** Rango de quien no tiene ninguno en la cola. */
export const UNRANKED: DuoRank = { tier: 'UNRANKED', division: 'IV', lp: 0 };

export interface DuoCandidate {
	discordId: string;
	rank: DuoRank;
	/** Fracción de partidas por línea (0..1), de las últimas partidas guardadas. */
	laneShares: Partial<Record<LaneKey, number>>;
	/** Partidas con línea conocida. Con pocas, la línea todavía no es confiable. */
	games: number;
}

/** Con menos partidas que esto no se sabe en qué línea juega, así que no se lo descarta por rol. */
export const MIN_GAMES_FOR_ROLE = 10;
/** Una línea cuenta como "suya" si jugó al menos esta fracción de las partidas. */
export const MIN_ROLE_SHARE = 0.15;
/** Puntaje de quien todavía no tiene partidas suficientes: va después de quien sí juega esa línea. */
const UNKNOWN_ROLE_SCORE = 0.05;

export interface DuoMatchOptions {
	queue: DuoQueue;
	hostRank: DuoRank;
	seekRole: SeekRole;
	candidates: readonly DuoCandidate[];
	limit: number;
}

/** Cuánto encaja un candidato con el rol buscado (0..1). `null` si no encaja y hay que descartarlo. */
export function roleScore(candidate: DuoCandidate, seekRole: SeekRole): number | null {
	if (seekRole === 'ANY') return 0;
	if (candidate.games < MIN_GAMES_FOR_ROLE) return UNKNOWN_ROLE_SCORE;
	const share = candidate.laneShares[seekRole] ?? 0;
	return share >= MIN_ROLE_SHARE ? share : null;
}

/**
 * Elige a quién avisarle de un dúo: misma liga, una más o una menos, que Riot los deje jugar juntos en esa cola
 * (Grandmaster y Challenger no, Master y Diamante tienen reglas propias) y que juegue el rol que se busca.
 * Va primero quien más juega ese rol; a igual rol, quien tiene el elo más cercano.
 */
export function rankDuoCandidates({ queue, hostRank, seekRole, candidates, limit }: DuoMatchOptions): DuoCandidate[] {
	const eligible: Array<{ candidate: DuoCandidate; score: number; distance: number }> = [];

	for (const candidate of candidates) {
		if (tierDistance(candidate.rank, hostRank) > 1) continue;
		if (!canDuo(queue, hostRank, candidate.rank)) continue;

		const score = roleScore(candidate, seekRole);
		if (score === null) continue;
		eligible.push({ candidate, score, distance: Math.abs(ladderPosition(candidate.rank) - ladderPosition(hostRank)) });
	}

	eligible.sort((left, right) => right.score - left.score || left.distance - right.distance || left.candidate.discordId.localeCompare(right.candidate.discordId));
	return eligible.slice(0, limit).map((entry) => entry.candidate);
}

/** Cuenta las partidas por línea. Usa solo las filas con una línea conocida. */
export function laneSharesFrom(rows: ReadonlyArray<{ lane: LaneKey | null }>): { shares: Partial<Record<LaneKey, number>>; games: number } {
	const counts = new Map<LaneKey, number>();
	let games = 0;

	for (const row of rows) {
		if (!row.lane) continue;
		counts.set(row.lane, (counts.get(row.lane) ?? 0) + 1);
		games++;
	}

	const shares: Partial<Record<LaneKey, number>> = {};
	for (const [lane, count] of counts) shares[lane] = count / games;
	return { shares, games };
}
