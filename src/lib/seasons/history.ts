import { container } from '@sapphire/framework';
import { QUEUES } from '../constants.js';
import { latestPatch } from './patch.js';
import { UNRANKED } from './labels.js';
import { getCurrentSeason } from './state.js';

/** Rango tal como lo informa Riot. */
export interface RankObservation {
	tier: string;
	division: string;
	lp: number;
	wins: number;
	losses: number;
}

/**
 * Guarda una foto del rango de la cola indicada, pero solo si cambió algo respecto de la última (tier, división, LP,
 * victorias o derrotas). Sin rango se guarda como `UNRANKED`. Devuelve `true` si agregó una fila.
 *
 * Cada foto lleva la season y el parche del momento: el cierre de season se basa en la última foto de la season vieja.
 */
export async function recordRankHistory(puuid: string, observed: RankObservation | null, queue: string = QUEUES.SOLO): Promise<boolean> {
	const { prisma } = container;
	const next = observed ?? { tier: UNRANKED, division: '', lp: 0, wins: 0, losses: 0 };

	const last = await prisma.orm.public.RankHistory
		.where({ puuid, queue })
		.orderBy((row) => row.capturedAt.desc())
		.first();
	if (
		last &&
		last.tier === next.tier &&
		last.division === next.division &&
		last.lp === next.lp &&
		last.wins === next.wins &&
		last.losses === next.losses
	) {
		return false;
	}

	const [season, patch] = await Promise.all([getCurrentSeason(), latestPatch()]);
	await prisma.orm.public.RankHistory.create({ puuid, queue, season, patch: patch ?? '', ...next });
	return true;
}
