/** Rango tal como lo guarda el bot: tier en mayúsculas (`PLATINUM`), división romana (`II`) y LP. */
export interface EloRank {
	tier: string;
	division: string;
	lp: number;
}

const TIER_ORDER = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND'] as const;
const DIVISIONS = ['IV', 'III', 'II', 'I'] as const;
/** Desde Master los LP no se reinician por división: se cuentan sobre este piso. */
const APEX_BASE = TIER_ORDER.length * 400;
const APEX_TIERS = new Set(['MASTER', 'GRANDMASTER', 'CHALLENGER']);

/**
 * Pasa un rango a una escala lineal: 400 puntos por tier, 100 por división, y los LP encima.
 * Iron IV 0 LP = 0, Gold IV 0 LP = 1200, Master 0 LP = 2800.
 */
export function rankToPoints(rank: EloRank): number {
	const tier = rank.tier.toUpperCase();
	if (APEX_TIERS.has(tier)) return APEX_BASE + Math.max(0, rank.lp);

	const tierIndex = TIER_ORDER.indexOf(tier as (typeof TIER_ORDER)[number]);
	if (tierIndex === -1) return 0;

	const divisionIndex = Math.max(0, DIVISIONS.indexOf(rank.division as (typeof DIVISIONS)[number]));
	return tierIndex * 400 + divisionIndex * 100 + Math.min(100, Math.max(0, rank.lp));
}

/** Inversa de `rankToPoints`. Por arriba de Master se muestra como `MASTER` con los LP que sobren. */
export function pointsToRank(points: number): EloRank {
	const value = Math.max(0, Math.round(points));
	if (value >= APEX_BASE) return { tier: 'MASTER', division: 'I', lp: value - APEX_BASE };

	const tierIndex = Math.floor(value / 400);
	const inTier = value - tierIndex * 400;
	const divisionIndex = Math.floor(inTier / 100);

	return { tier: TIER_ORDER[tierIndex]!, division: DIVISIONS[divisionIndex]!, lp: inTier - divisionIndex * 100 };
}

/** Promedio de rangos. Los que no tienen rango no entran. `null` si no hay ninguno. */
export function averageRank(ranks: ReadonlyArray<EloRank | null | undefined>): { rank: EloRank; players: number } | null {
	const ranked = ranks.filter((rank): rank is EloRank => Boolean(rank));
	if (ranked.length === 0) return null;

	const total = ranked.reduce((sum, rank) => sum + rankToPoints(rank), 0);
	return { rank: pointsToRank(total / ranked.length), players: ranked.length };
}
