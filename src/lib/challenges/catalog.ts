import { ARENA_QUEUE_IDS, isArenaMatch, LANE_ORDER, SR_QUEUE_IDS, type LaneKey } from '../profile/stats.js';
import type { ChallengeMatch, ChallengeParams, ChallengeParticipant, EvalContext, EvalResult } from './types.js';

/* -------------------------------------------------------------------------- */
/*  Qué partidas cuentan                                                       */
/* -------------------------------------------------------------------------- */

const RANKED_QUEUE_IDS: readonly number[] = [420, 440];
const ARAM_QUEUE_IDS: readonly number[] = [450, 2400];
/** Todas las colas que cuentan para los challenges: se excluyen personalizadas y partidas contra bots. */
export const COUNTABLE_QUEUE_IDS: readonly number[] = [...new Set([...SR_QUEUE_IDS, ...ARAM_QUEUE_IDS, ...ARENA_QUEUE_IDS])];

const isSummonersRift = (match: ChallengeMatch) => SR_QUEUE_IDS.includes(match.queueId);
/** Misma regla que el perfil y la carga de partidas: por cola o por modo de juego (CHERRY), así un cambio de ID de cola de Riot no rompe Arena. */
const isArena = (match: ChallengeMatch) => isArenaMatch(match.queueId, match.gameMode);

/** En Arena se gana quedando entre los 4 primeros equipos; en el resto, ganando. */
export function didWin(match: ChallengeMatch): boolean {
	return isArena(match) && match.me.placement !== null ? match.me.placement <= 4 : match.me.win;
}

function kda(participant: ChallengeParticipant): number {
	return participant.deaths === 0 ? participant.kills + participant.assists : (participant.kills + participant.assists) / participant.deaths;
}

/* -------------------------------------------------------------------------- */
/*  Evaluadores                                                                */
/* -------------------------------------------------------------------------- */

/** Cuenta las partidas que cumplen y devuelve el avance. Completa en la partida que llega a la meta. */
function countMatching(matches: readonly ChallengeMatch[], target: number, predicate: (match: ChallengeMatch) => boolean): EvalResult {
	let count = 0;
	for (const match of matches) {
		if (!predicate(match)) continue;
		count++;
		if (count >= target) return { progress: target, completedAt: match.endedAt, completedMatchId: match.matchId };
	}
	return { progress: count, completedAt: null, completedMatchId: null };
}

function distinctChampions(matches: readonly ChallengeMatch[], target: number): EvalResult {
	const seen = new Set<number>();
	for (const match of matches) {
		seen.add(match.me.championId);
		if (seen.size >= target) return { progress: target, completedAt: match.endedAt, completedMatchId: match.matchId };
	}
	return { progress: seen.size, completedAt: null, completedMatchId: null };
}

function winStreak(matches: readonly ChallengeMatch[], target: number): EvalResult {
	let current = 0;
	let best = 0;
	for (const match of matches) {
		current = didWin(match) ? current + 1 : 0;
		best = Math.max(best, current);
		if (current >= target) return { progress: target, completedAt: match.endedAt, completedMatchId: match.matchId };
	}
	return { progress: Math.min(best, target), completedAt: null, completedMatchId: null };
}

/* -------------------------------------------------------------------------- */
/*  Catálogo                                                                   */
/* -------------------------------------------------------------------------- */

export interface Variant {
	target: number;
	/** Puntos base (1 a 5). */
	base: number;
	/** Umbral numérico, para los desafíos que lo usan. */
	threshold?: number;
}

export interface TemplateDefinition {
	key: string;
	variants: readonly Variant[];
	/** Pide un campeón (se elige de la rotación gratuita). */
	needsChampion?: boolean;
	/** Pide una línea. */
	needsRole?: boolean;
	title(params: ChallengeParams, variant: Variant): string;
	description(params: ChallengeParams, variant: Variant): string;
	evaluate(matches: readonly ChallengeMatch[], target: number, params: ChallengeParams, context: EvalContext): EvalResult;
}

const ROLE_LABELS: Record<LaneKey, string> = { TOP: 'Top', JUNGLE: 'Jungla', MID: 'Mid', ADC: 'ADC', SUPPORT: 'Support' };
const plural = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

export const TEMPLATES: readonly TemplateDefinition[] = [
	{
		key: 'PLAY_GAMES',
		variants: [{ target: 6, base: 1 }, { target: 12, base: 3 }, { target: 20, base: 5 }],
		title: () => 'Maratón',
		description: (_p, v) => `Jugá ${v.target} partidas, en cualquier cola menos personalizadas.`,
		evaluate: (matches, target) => countMatching(matches, target, () => true)
	},
	{
		key: 'WIN_GAMES',
		variants: [{ target: 2, base: 1 }, { target: 4, base: 2 }, { target: 7, base: 4 }],
		title: () => 'Ganador',
		description: (_p, v) => `Ganá ${plural(v.target, 'partida', 'partidas')}.`,
		evaluate: (matches, target) => countMatching(matches, target, didWin)
	},
	{
		key: 'PLAY_CHAMPION',
		needsChampion: true,
		variants: [{ target: 2, base: 1 }, { target: 4, base: 2 }, { target: 6, base: 4 }],
		title: (p) => `Campeón de la semana: ${p.championName ?? '?'}`,
		description: (p, v) => `Jugá ${v.target} partidas con ${p.championName ?? 'el campeón'}. Está en la rotación gratuita.`,
		evaluate: (matches, target, params) => countMatching(matches, target, (m) => m.me.championId === params.championId)
	},
	{
		key: 'DIFFERENT_CHAMPIONS',
		variants: [{ target: 4, base: 1 }, { target: 6, base: 2 }, { target: 9, base: 4 }],
		title: () => 'Sin repetir',
		description: (_p, v) => `Jugá partidas con ${v.target} campeones distintos.`,
		evaluate: (matches, target) => distinctChampions(matches, target)
	},
	{
		key: 'WIN_ROLE',
		needsRole: true,
		variants: [{ target: 1, base: 2 }, { target: 2, base: 3 }, { target: 3, base: 5 }],
		title: (p) => `Misión ${ROLE_LABELS[p.role ?? 'MID']}`,
		description: (p, v) => `Ganá ${plural(v.target, 'partida', 'partidas')} de ${ROLE_LABELS[p.role ?? 'MID']} en la Grieta del Invocador.`,
		evaluate: (matches, target, params) => countMatching(matches, target, (m) => isSummonersRift(m) && m.me.lane === params.role && didWin(m))
	},
	{
		key: 'TOP_DAMAGE_WIN',
		variants: [{ target: 1, base: 3 }, { target: 2, base: 5 }],
		title: () => 'Carry del equipo',
		description: (_p, v) => `Ganá ${v.target === 1 ? 'una partida' : `${v.target} partidas`} siendo quien más daño hace en tu equipo.`,
		evaluate: (matches, target) =>
			countMatching(matches, target, (m) => {
				if (isArena(m) || !didWin(m) || m.me.damage === null) return false;
				return m.team.every((mate) => mate.puuid === m.me.puuid || (mate.damage ?? 0) <= (m.me.damage ?? 0));
			})
	},
	{
		key: 'WIN_STREAK',
		variants: [{ target: 2, base: 2 }, { target: 3, base: 4 }, { target: 4, base: 5 }],
		title: () => 'En racha',
		description: (_p, v) => `Ganá ${v.target} partidas seguidas.`,
		evaluate: (matches, target) => winStreak(matches, target)
	},
	{
		key: 'ARENA_TOP4',
		variants: [{ target: 1, base: 1 }, { target: 2, base: 2 }, { target: 4, base: 4 }],
		title: () => 'Arena: entre los mejores',
		description: (_p, v) => `Terminá entre los 4 mejores equipos de Arena ${v.target === 1 ? 'una vez' : `${v.target} veces`}.`,
		evaluate: (matches, target) => countMatching(matches, target, (m) => isArena(m) && m.me.placement !== null && m.me.placement <= 4)
	},
	{
		key: 'ARENA_WIN',
		variants: [{ target: 1, base: 5 }],
		title: () => 'Arena: el primero',
		description: () => 'Ganá una partida de Arena quedando en el primer puesto.',
		evaluate: (matches, target) => countMatching(matches, target, (m) => isArena(m) && m.me.placement === 1)
	},
	{
		key: 'ARAM_WINS',
		variants: [{ target: 1, base: 1 }, { target: 3, base: 3 }],
		title: () => 'Rey del ARAM',
		description: (_p, v) => `Ganá ${v.target === 1 ? 'un ARAM' : `${v.target} ARAM`}.`,
		evaluate: (matches, target) => countMatching(matches, target, (m) => ARAM_QUEUE_IDS.includes(m.queueId) && didWin(m))
	},
	{
		key: 'PLAY_WITH_MEMBER',
		variants: [{ target: 1, base: 1 }, { target: 3, base: 2 }, { target: 6, base: 4 }],
		title: () => 'Mejor acompañado',
		description: (_p, v) => `Jugá ${plural(v.target, 'partida', 'partidas')} en el mismo equipo que otro miembro del servidor.`,
		evaluate: (matches, target, _params, context) =>
			countMatching(matches, target, (m) => !isArena(m) && m.team.some((mate) => mate.puuid !== m.me.puuid && context.serverPuuids.has(mate.puuid)))
	},
	{
		key: 'KDA_GAME',
		variants: [{ target: 1, base: 3, threshold: 5 }, { target: 1, base: 5, threshold: 8 }],
		title: () => 'KDA de otro nivel',
		description: (p) => `Hacé una partida con un KDA de ${p.threshold ?? 5} o más (con al menos 8 entre kills y asistencias).`,
		evaluate: (matches, target, params) =>
			countMatching(matches, target, (m) => !isArena(m) && m.me.kills + m.me.assists >= 8 && kda(m.me) >= (params.threshold ?? 5))
	},
	{
		key: 'VISION_GAMES',
		variants: [{ target: 2, base: 2, threshold: 35 }, { target: 4, base: 3, threshold: 35 }],
		title: () => 'Ojo de águila',
		description: (p, v) => `Llegá a ${p.threshold ?? 35} de puntaje de visión en ${plural(v.target, 'partida', 'partidas')}.`,
		evaluate: (matches, target, params) => countMatching(matches, target, (m) => isSummonersRift(m) && (m.me.visionScore ?? 0) >= (params.threshold ?? 35))
	},
	{
		key: 'FARM_GAME',
		variants: [{ target: 1, base: 3, threshold: 7 }, { target: 1, base: 5, threshold: 9 }],
		title: () => 'Granjero',
		description: (p) => `Llegá a ${p.threshold ?? 7} de CS por minuto en una partida de 20 minutos o más, sin jugar de Support.`,
		evaluate: (matches, target, params) =>
			countMatching(matches, target, (m) => {
				if (!isSummonersRift(m) || m.durationSec < 20 * 60 || m.me.lane === 'SUPPORT' || m.me.cs === null) return false;
				return m.me.cs / (m.durationSec / 60) >= (params.threshold ?? 7);
			})
	},
	{
		key: 'RANKED_GAMES',
		variants: [{ target: 2, base: 1 }, { target: 4, base: 3 }, { target: 8, base: 5 }],
		title: () => 'Al ruedo',
		description: (_p, v) => `Jugá ${v.target} partidas rankeadas (Solo/Duo o Flex).`,
		evaluate: (matches, target) => countMatching(matches, target, (m) => RANKED_QUEUE_IDS.includes(m.queueId))
	},
	{
		key: 'LONG_WIN',
		variants: [{ target: 1, base: 3 }],
		title: () => 'Partida eterna',
		description: () => 'Ganá una partida de 35 minutos o más.',
		evaluate: (matches, target) => countMatching(matches, target, (m) => isSummonersRift(m) && didWin(m) && m.durationSec >= 35 * 60)
	},
	{
		key: 'QUICK_WIN',
		variants: [{ target: 1, base: 2 }],
		title: () => 'Relámpago',
		description: () => 'Ganá una partida de la Grieta en menos de 22 minutos.',
		evaluate: (matches, target) => countMatching(matches, target, (m) => isSummonersRift(m) && didWin(m) && m.durationSec < 22 * 60)
	}
];

export function getTemplate(key: string): TemplateDefinition | undefined {
	return TEMPLATES.find((template) => template.key === key);
}

export { LANE_ORDER };
