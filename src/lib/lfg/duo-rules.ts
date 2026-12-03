/**
 * Reglas de dúo de Ranked Solo/Duo según Riot (soporte: "Ranked Tiers, Divisions, and Queues", y el parche 26.15
 * que devolvió el dúo en Master y lo cerró en Grandmaster y Challenger).
 *
 * Hay una regla más que acá no se puede aplicar: Riot también mira el MMR oculto (por ejemplo, un Diamante con
 * MMR de Master no puede jugar dúo con Esmeralda). Eso no se ve desde la API, así que alguna pareja que este
 * archivo da por válida puede ser rechazada por el juego al entrar a la cola.
 */

export interface DuoRank {
	tier: string;
	/** `IV`, `III`, `II` o `I`. En Master o más no se usa. */
	division: string;
	/** LP dentro del tier. En Master o más cuenta desde 0. */
	lp: number;
}

const TIERS = ['IRON', 'BRONZE', 'SILVER', 'GOLD', 'PLATINUM', 'EMERALD', 'DIAMOND', 'MASTER', 'GRANDMASTER', 'CHALLENGER'] as const;
type Tier = (typeof TIERS)[number];

const DIVISIONS: Record<string, number> = { IV: 0, III: 1, II: 2, I: 3 };

/** Master: contra Diamante I solo con menos de 200 LP, y contra otro Master a 400 LP o menos de diferencia. */
export const MASTER_VS_DIAMOND_MAX_LP = 200;
export const MASTER_VS_MASTER_MAX_LP_GAP = 400;
/** Dentro de Diamante, la pareja tiene que estar a dos divisiones o menos. */
export const DIAMOND_MAX_DIVISION_GAP = 2;

function tierOf(rank: DuoRank): Tier | 'UNRANKED' {
	const tier = rank.tier.toUpperCase();
	return (TIERS as readonly string[]).includes(tier) ? (tier as Tier) : 'UNRANKED';
}

function tierIdx(tier: Tier): number {
	return TIERS.indexOf(tier);
}

function divisionOf(rank: DuoRank): number {
	return DIVISIONS[rank.division.toUpperCase()] ?? 0;
}

/** Grandmaster y Challenger no pueden jugar dúo en Solo/Duo. */
export function isDuoBanned(rank: DuoRank): boolean {
	const tier = tierOf(rank);
	return tier === 'GRANDMASTER' || tier === 'CHALLENGER';
}

/** Lo que cada tier permite como pareja, mirado desde ese jugador (Iron a Esmeralda y Diamante IV a II). */
function windowAllows(self: DuoRank, other: DuoRank): boolean {
	const selfTier = tierOf(self);
	const otherTier = tierOf(other);
	if (selfTier === 'UNRANKED' || otherTier === 'UNRANKED') return false;

	const o = tierIdx(otherTier);
	switch (selfTier) {
		case 'IRON':
		case 'BRONZE':
			return o <= tierIdx('SILVER');
		case 'SILVER':
			return o <= tierIdx('GOLD');
		case 'GOLD':
			return o >= tierIdx('SILVER') && o <= tierIdx('PLATINUM');
		case 'PLATINUM':
			return o >= tierIdx('GOLD') && o <= tierIdx('EMERALD');
		case 'EMERALD':
			// De Platino a Diamante III.
			return otherTier === 'PLATINUM' || otherTier === 'EMERALD' || (otherTier === 'DIAMOND' && divisionOf(other) <= DIVISIONS.III!);
		case 'DIAMOND':
			// Diamante IV a II: de Esmeralda II a Diamante II. (Diamante I con Diamante y Master se resuelve aparte.)
			return divisionOf(self) < DIVISIONS.I! && ((otherTier === 'EMERALD' && divisionOf(other) >= DIVISIONS.II!) || otherTier === 'DIAMOND');
		default:
			return false;
	}
}

/**
 * ¿Pueden jugar dúo estas dos personas en Ranked Solo/Duo? Sin rango (sin clasificar) solo se acepta contra
 * otro sin rango o contra Plata o menos.
 */
export function canDuoSolo(a: DuoRank, b: DuoRank): boolean {
	const tierA = tierOf(a);
	const tierB = tierOf(b);

	if (isDuoBanned(a) || isDuoBanned(b)) return false;

	if (tierA === 'UNRANKED' || tierB === 'UNRANKED') {
		const other = tierA === 'UNRANKED' ? tierB : tierA;
		return other === 'UNRANKED' || tierIdx(other) <= tierIdx('SILVER');
	}

	// Master
	if (tierA === 'MASTER' && tierB === 'MASTER') return Math.abs(a.lp - b.lp) <= MASTER_VS_MASTER_MAX_LP_GAP;
	if (tierA === 'MASTER' || tierB === 'MASTER') {
		const master = tierA === 'MASTER' ? a : b;
		const other = tierA === 'MASTER' ? b : a;
		return tierOf(other) === 'DIAMOND' && divisionOf(other) === DIVISIONS.I && master.lp < MASTER_VS_DIAMOND_MAX_LP;
	}

	// Diamante con Diamante: a dos divisiones o menos (D4-D2 y D3-D1).
	if (tierA === 'DIAMOND' && tierB === 'DIAMOND') return Math.abs(divisionOf(a) - divisionOf(b)) <= DIAMOND_MAX_DIVISION_GAP;

	// Resto: las dos personas tienen que aceptar a la otra.
	return windowAllows(a, b) && windowAllows(b, a);
}

/** Ranked Flex no tiene restricciones de Diamante para abajo; con Master o más hay que ser al menos Esmeralda. */
export function canDuoFlex(a: DuoRank, b: DuoRank): boolean {
	const apex = (rank: DuoRank) => tierIdx(tierOf(rank) === 'UNRANKED' ? 'IRON' : (tierOf(rank) as Tier)) >= tierIdx('MASTER');
	const belowEmerald = (rank: DuoRank) => tierOf(rank) === 'UNRANKED' || tierIdx(tierOf(rank) as Tier) < tierIdx('EMERALD');

	if (apex(a) && belowEmerald(b)) return false;
	if (apex(b) && belowEmerald(a)) return false;
	return true;
}

/** Aplica la regla de la cola elegida. */
export function canDuo(queue: 'SOLO' | 'FLEX', a: DuoRank, b: DuoRank): boolean {
	return queue === 'FLEX' ? canDuoFlex(a, b) : canDuoSolo(a, b);
}

/** Posición en la escalera, para ordenar por cercanía de elo. Master o más suma el LP. */
export function ladderPosition(rank: DuoRank): number {
	const tier = tierOf(rank);
	if (tier === 'UNRANKED') return -4;

	const index = tierIdx(tier);
	if (index <= tierIdx('DIAMOND')) return index * 4 + divisionOf(rank) + rank.lp / 100;
	return tierIdx('MASTER') * 4 + (index - tierIdx('MASTER')) * 10 + rank.lp / 100;
}

/** Cuántos tiers separan a dos rangos (sin clasificar cuenta como debajo de Iron). */
export function tierDistance(a: DuoRank, b: DuoRank): number {
	const index = (rank: DuoRank) => (tierOf(rank) === 'UNRANKED' ? -1 : tierIdx(tierOf(rank) as Tier));
	return Math.abs(index(a) - index(b));
}
