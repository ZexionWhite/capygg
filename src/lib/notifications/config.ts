/**
 * Qué avisa el canal de notificaciones y cada cuánto. Pensado para que sea un canal liviano: pocos avisos y que valgan la pena.
 */
export const NOTIFICATIONS = {
	/** Rachas de victorias que se avisan (solo se avisa al llegar a cada escalón, no en cada partida). */
	winStreakSteps: [5, 8, 10, 15],
	lossStreakSteps: [5, 8, 10],
	/** LP que se festejan en Master, Grandmaster y Challenger (en el resto los LP no pasan de 100). */
	lpMilestones: [100, 200, 300, 500, 750, 1000, 1500],
	/** Las rachas se miran en Solo/Duo (cola 420), sin contar remakes. */
	streakQueueId: 420,
	streakLookback: 25,
	/** Tope de avisos por persona en cada revisión, por si pasaron muchas cosas juntas (por ejemplo después de un corte). */
	maxEventsPerPlayer: 3
} as const;
