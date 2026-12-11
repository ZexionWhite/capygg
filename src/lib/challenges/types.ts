import type { LaneKey } from '../profile/stats.js';

/** Jugador dentro de una partida, con lo que hace falta para evaluar los desafíos. */
export interface ChallengeParticipant {
	puuid: string;
	championId: number;
	championName: string;
	teamId: number | null;
	lane: LaneKey | null;
	win: boolean;
	kills: number;
	deaths: number;
	assists: number;
	damage: number | null;
	visionScore: number | null;
	cs: number | null;
	placement: number | null;
}

/** Una partida de una persona, lista para evaluar. */
export interface ChallengeMatch {
	matchId: string;
	/** Cuándo terminó la partida. Es lo que ordena a quién completó primero. */
	endedAt: Date;
	queueId: number;
	gameMode: string;
	durationSec: number;
	me: ChallengeParticipant;
	/** Mi equipo, incluyéndome. En Arena queda vacío. */
	team: ChallengeParticipant[];
}

export interface EvalContext {
	/** Cuentas de todos los miembros verificados del servidor. */
	serverPuuids: ReadonlySet<string>;
}

export interface EvalResult {
	progress: number;
	completedAt: Date | null;
	completedMatchId: string | null;
}

export interface ChallengeParams {
	championId?: number;
	championKey?: string;
	championName?: string;
	role?: LaneKey;
	/** Umbral numérico (KDA, CS por minuto, puntaje de visión). */
	threshold?: number;
}

export interface ChallengeSpec {
	slot: number;
	template: string;
	params: ChallengeParams;
	target: number;
	basePoints: number;
}

export interface ChampionRef {
	id: number;
	key: string;
	name: string;
}
