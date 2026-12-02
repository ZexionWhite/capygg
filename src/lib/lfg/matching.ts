import type { LaneKey } from '../profile/stats.js';
import type { SeekRole } from './constants.js';

/** Escalera de ligas, de menor a mayor. `UNRANKED` queda abajo de todo. */
export const TIER_LADDER = ['UNRANKED', 'IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'] as const;

export function tierIndex(tier: string | null | undefined): number {
	const index = TIER_LADDER.indexOf((tier ?? 'UNRANKED').toUpperCase() as (typeof TIER_LADDER)[number]);
	return index === -1 ? 0 : index;
}

export interface DuoCandidate {
	discordId: string;
	tierIdx: number;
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
	hostTierIdx: number;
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
 * Elige a quién avisarle de un dúo: misma liga, una más o una menos, y que juegue el rol que se busca.
 * Va primero quien más juega ese rol; a igual rol, quien está en la misma liga.
 */
export function rankDuoCandidates({ hostTierIdx, seekRole, candidates, limit }: DuoMatchOptions): DuoCandidate[] {
	const eligible: Array<{ candidate: DuoCandidate; score: number; distance: number }> = [];

	for (const candidate of candidates) {
		const distance = Math.abs(candidate.tierIdx - hostTierIdx);
		if (distance > 1) continue;

		const score = roleScore(candidate, seekRole);
		if (score === null) continue;
		eligible.push({ candidate, score, distance });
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
