/**
 * Escala lineal de rangos para comparar: Iron IV = 0, Iron I = 3, Bronze IV = 4 ... Diamond I = 27,
 * y los tiers altos (Master, Grandmaster, Challenger) = 28, 29 y 30, que no tienen divisiones.
 */
const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'] as const;
const DIVISIONS = ['IV', 'III', 'II', 'I'] as const;
const FIRST_APEX_TIER = 7;
const FIRST_APEX_ORDINAL = FIRST_APEX_TIER * 4;

const TIER_LABEL: Record<(typeof TIERS)[number], string> = {
	IRON: 'Iron',
	BRONZE: 'Bronze',
	SILVER: 'Silver',
	GOLD: 'Gold',
	PLATINUM: 'Platinum',
	EMERALD: 'Emerald',
	DIAMOND: 'Diamond',
	MASTER: 'Master',
	GRANDMASTER: 'Grandmaster',
	CHALLENGER: 'Challenger'
};

/** `null` si no es un rango válido (sin rango, o un tier que no conocemos). */
export function rankOrdinal(tier: string, division: string | null): number | null {
	const tierIndex = TIERS.indexOf(tier.toUpperCase() as (typeof TIERS)[number]);
	if (tierIndex === -1) return null;
	if (tierIndex >= FIRST_APEX_TIER) return FIRST_APEX_ORDINAL + (tierIndex - FIRST_APEX_TIER);

	const divisionIndex = DIVISIONS.indexOf((division ?? '') as (typeof DIVISIONS)[number]);
	return divisionIndex === -1 ? null : tierIndex * 4 + divisionIndex;
}

/** Índice de tier (0 = Iron ... 9 = Challenger) de una posición de la escala. */
export function tierIndexOf(ordinal: number): number {
	return ordinal >= FIRST_APEX_ORDINAL ? FIRST_APEX_TIER + (ordinal - FIRST_APEX_ORDINAL) : Math.floor(ordinal / 4);
}

export function isApex(ordinal: number): boolean {
	return ordinal >= FIRST_APEX_ORDINAL;
}

/** "Gold II" o, en los tiers altos, "Master". */
export function rankLabel(ordinal: number): string {
	const tier = TIERS[tierIndexOf(ordinal)]!;
	return isApex(ordinal) ? TIER_LABEL[tier] : `${TIER_LABEL[tier]} ${DIVISIONS[ordinal % 4]}`;
}

/** Solo el tier: "Gold", "Master". */
export function tierLabel(ordinal: number): string {
	return TIER_LABEL[TIERS[tierIndexOf(ordinal)]!];
}
