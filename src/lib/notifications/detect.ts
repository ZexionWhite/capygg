import { NOTIFICATIONS } from './config.js';
import { isApex, tierIndexOf } from './ranks.js';

/** Lo que se guarda de cada cuenta entre una revisión y otra. */
export interface StoredState {
	rankOrdinal: number | null;
	peakOrdinal: number | null;
	lp: number;
	lpMilestone: number;
	winStreak: number;
	lossStreak: number;
}

export type PlayerEvent =
	| { type: 'promotion'; to: number; tierChange: boolean; newPeak: boolean }
	| { type: 'demotion'; to: number }
	| { type: 'lp-milestone'; ordinal: number; lp: number }
	| { type: 'win-streak'; length: number }
	| { type: 'loss-streak'; length: number };

/** El escalón más alto que no pasa de `value` (0 si no llega al primero). */
export function stepFloor(value: number, steps: readonly number[]): number {
	let reached = 0;
	for (const step of steps) if (value >= step) reached = step;
	return reached;
}

/** El hito de LP más alto alcanzado; solo cuenta en los tiers altos. */
function milestoneFor(ordinal: number | null, lp: number): number {
	return ordinal !== null && isApex(ordinal) ? stepFloor(lp, NOTIFICATIONS.lpMilestones) : 0;
}

export interface RankChange {
	events: PlayerEvent[];
	next: Pick<StoredState, 'rankOrdinal' | 'peakOrdinal' | 'lp' | 'lpMilestone'>;
}

/**
 * Compara el rango de ahora con el guardado.
 *
 * - La primera vez que se ve una cuenta solo se guarda, sin avisar (si no, al conectar a todos saldría un aviso por persona).
 * - Pasar de sin rango a tener rango, o al revés, no avisa.
 * - Una caída de más de un escalón de una sola vez se toma como reinicio de temporada y tampoco avisa.
 * - Subir a un rango más alto que cualquiera visto antes es la misma subida marcada como nuevo peak.
 */
export function detectRankChange(prev: StoredState | null, current: { ordinal: number | null; lp: number }): RankChange {
	const { ordinal, lp } = current;

	if (!prev) {
		return { events: [], next: { rankOrdinal: ordinal, peakOrdinal: ordinal, lp, lpMilestone: milestoneFor(ordinal, lp) } };
	}

	if (ordinal === null) {
		return { events: [], next: { rankOrdinal: null, peakOrdinal: prev.peakOrdinal, lp: 0, lpMilestone: 0 } };
	}

	const peakOrdinal = Math.max(prev.peakOrdinal ?? -1, ordinal);

	if (prev.rankOrdinal === null) {
		return { events: [], next: { rankOrdinal: ordinal, peakOrdinal, lp, lpMilestone: milestoneFor(ordinal, lp) } };
	}

	const events: PlayerEvent[] = [];
	const diff = ordinal - prev.rankOrdinal;
	const tierChange = tierIndexOf(ordinal) !== tierIndexOf(prev.rankOrdinal);

	if (diff > 0) {
		events.push({ type: 'promotion', to: ordinal, tierChange, newPeak: prev.peakOrdinal === null || ordinal > prev.peakOrdinal });
	} else if (diff === -1) {
		events.push({ type: 'demotion', to: ordinal });
	}

	let lpMilestone = prev.lpMilestone;

	if (!isApex(ordinal)) {
		lpMilestone = 0;
	} else if (tierChange || !isApex(prev.rankOrdinal)) {
		// Recién entra a este tier alto: se parte desde sus LP de ahora, sin avisar el hito (ya se avisa la subida).
		lpMilestone = milestoneFor(ordinal, lp);
	} else {
		const reached = milestoneFor(ordinal, lp);
		if (reached > lpMilestone) {
			events.push({ type: 'lp-milestone', ordinal, lp: reached });
			lpMilestone = reached;
		}
	}

	return { events, next: { rankOrdinal: ordinal, peakOrdinal, lp, lpMilestone } };
}

export interface StreakChange {
	events: PlayerEvent[];
	next: Pick<StoredState, 'winStreak' | 'lossStreak'>;
}

/**
 * Rachas a partir de los resultados de Solo/Duo, del más nuevo al más viejo (`true` = victoria).
 * Se avisa al llegar a cada escalón (5, 8, 10...) y el escalón se reinicia cuando la racha se corta.
 */
export function detectStreaks(prev: Pick<StoredState, 'winStreak' | 'lossStreak'> | null, results: readonly boolean[]): StreakChange {
	const latest = results[0];
	let length = 0;
	while (length < results.length && results[length] === latest) length++;

	const winStreak = latest === true ? stepFloor(length, NOTIFICATIONS.winStreakSteps) : 0;
	const lossStreak = latest === false ? stepFloor(length, NOTIFICATIONS.lossStreakSteps) : 0;

	const events: PlayerEvent[] = [];
	if (prev) {
		if (winStreak > prev.winStreak) events.push({ type: 'win-streak', length });
		if (lossStreak > prev.lossStreak) events.push({ type: 'loss-streak', length });
	}

	return { events, next: { winStreak, lossStreak } };
}
