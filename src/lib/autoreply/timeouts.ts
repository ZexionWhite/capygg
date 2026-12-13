/**
 * Timeout a quien insulta de verdad al bot. Vive en su propio archivo (y no en config.ts) para que viaje con el repo.
 * Solo corre en los servidores donde se lo activó con `/autoreply timeouts:Activar`.
 */
export const INSULT_TIMEOUT = {
	/** Probabilidad de que un insulto fuerte, dicho mencionando o respondiendo al bot, termine en timeout en vez de en una respuesta. */
	mentionChance: 0.3,
	/** Cuando solo escriben su nombre (sin mencionarlo) puede no ser con él: por defecto no se castiga. */
	namedChance: 0,
	minMinutes: 1,
	maxMinutes: 10,
	/** Tope de timeouts por servidor y por hora, por si alguien se pone a probar los límites. */
	guildHourlyCap: 6
} as const;

/** Minutos al azar entre el mínimo y el máximo, ambos incluidos. */
export function randomTimeoutMinutes(rng: () => number = Math.random): number {
	const span = INSULT_TIMEOUT.maxMinutes - INSULT_TIMEOUT.minMinutes + 1;
	return INSULT_TIMEOUT.minMinutes + Math.min(span - 1, Math.floor(rng() * span));
}

/** \"1 minuto\" / \"7 minutos\". */
export function formatMinutes(minutes: number): string {
	return `${minutes} ${minutes === 1 ? 'minuto' : 'minutos'}`;
}
