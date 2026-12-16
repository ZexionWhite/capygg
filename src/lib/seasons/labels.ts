import { rankOrdinal } from '../notifications/ranks.js';

/** Un rango de una season cerrada, tal como lo informa Riot (`PLATINUM`, `II`). */
export interface SeasonRank {
	tier: string;
	division: string;
}

export const UNRANKED = 'UNRANKED';

const TIER_ORDER = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'] as const;
const APEX = new Set(['MASTER', 'GRANDMASTER', 'CHALLENGER']);
const TIER_NAME: Record<string, string> = {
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
const TIER_LETTER: Record<string, string> = { IRON: 'I', BRONZE: 'B', SILVER: 'S', GOLD: 'G', PLATINUM: 'P', EMERALD: 'E', DIAMOND: 'D', MASTER: 'M', GRANDMASTER: 'GM', CHALLENGER: 'C' };
const ROMAN_TO_NUMBER: Record<string, string> = { IV: '4', III: '3', II: '2', I: '1' };

export function isKnownTier(tier: string): boolean {
	return (TIER_ORDER as readonly string[]).includes(tier.toUpperCase());
}

export function isApexTier(tier: string): boolean {
	return APEX.has(tier.toUpperCase());
}

/** "Gold II" o, en los tiers altos, "Master". */
export function fullRankLabel(rank: SeasonRank): string {
	const tier = rank.tier.toUpperCase();
	const name = TIER_NAME[tier] ?? rank.tier;
	return isApexTier(tier) || !rank.division ? name : `${name} ${rank.division}`;
}

/** Versión corta para las pills apretadas: "G2", "S3", "GM", "C". */
export function shortRankLabel(rank: SeasonRank): string {
	const tier = rank.tier.toUpperCase();
	const letter = TIER_LETTER[tier] ?? tier.charAt(0);
	return isApexTier(tier) || !rank.division ? letter : `${letter}${ROMAN_TO_NUMBER[rank.division] ?? ''}`;
}

/** Posición en la escala de rangos (Iron IV = 0 ... Challenger = 30), `null` si no tiene rango. */
export function ordinalOf(rank: { tier: string; division: string }): number | null {
	return rank.tier.toUpperCase() === UNRANKED ? null : rankOrdinal(rank.tier, rank.division || 'I');
}
