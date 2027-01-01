import { container } from '@sapphire/framework';
import { QUEUES } from '../constants.js';
import { createLogger } from '../logger.js';
import { ordinalOf, UNRANKED } from './labels.js';
import { advanceSeason, getCurrentSeason } from './state.js';
import { latestPatch, seasonOfPatch } from './patch.js';

const log = createLogger('seasons');

/** Ventana, antes del cambio de season, en la que se busca una caída de reset que se haya colado con la season vieja. */
const RESET_LOOKBACK_MS = 48 * 60 * 60_000;
const ROWS_PER_ACCOUNT = 80;

export interface HistoryRow {
	tier: string;
	division: string;
	lp: number;
	capturedAt: Date;
}

/** Pasar de tener rango a no tenerlo, o caer 2 o más divisiones de golpe, no es jugar: es el reset. */
function looksLikeReset(previous: HistoryRow, current: HistoryRow): boolean {
	const before = ordinalOf(previous);
	if (before === null) return false;
	const after = ordinalOf(current);
	return after === null || before - after >= 2;
}

/**
 * Rango final de una season a partir de sus fotos (de la más vieja a la más nueva): la última foto de esa season.
 *
 * Data Dragon puede actualizar su versión unas horas después de que Riot resetea los rangos. Las fotos de ese hueco
 * quedan con la season vieja pero ya tienen el rango reseteado, así que en las últimas 48 horas se busca el primer
 * paso de "tenía rango" a "reseteado" y el final es la foto anterior a ese paso.
 */
export function pickFinalRow<T extends HistoryRow>(rows: readonly T[], closedAt: Date): T | null {
	if (rows.length === 0) return null;

	const cutoff = closedAt.getTime() - RESET_LOOKBACK_MS;
	for (let index = 1; index < rows.length; index++) {
		const previous = rows[index - 1]!;
		const current = rows[index]!;
		if (current.capturedAt.getTime() >= cutoff && looksLikeReset(previous, current)) return previous;
	}

	return rows[rows.length - 1]!;
}

export interface FinalizeSummary {
	season: number;
	finalized: number;
	unranked: number;
	keptManual: number;
}

/**
 * Cierra una season: guarda el rango final de cada cuenta que tenga fotos en ella. Es idempotente (se puede repetir) y
 * no pisa lo cargado a mano con /force-past-season. No cambia la season actual.
 */
export async function finalizeSeason(season: number, closedAt = new Date()): Promise<FinalizeSummary> {
	const { prisma } = container;
	const queue = QUEUES.SOLO;
	const summary: FinalizeSummary = { season, finalized: 0, unranked: 0, keptManual: 0 };

	const historyAccounts = await prisma.orm.public.RankHistory
		.where({ season, queue })
		.select('puuid')
		.all();
	const accounts = [...new Set(historyAccounts.map((account) => account.puuid))].map((puuid) => ({ puuid }));

	for (const { puuid } of accounts) {
		const rows = await prisma.orm.public.RankHistory
			.where({ puuid, season, queue })
			.orderBy((row) => row.capturedAt.desc())
			.limit(ROWS_PER_ACCOUNT)
			.all();
		const final = pickFinalRow([...rows].reverse(), closedAt);
		if (!final) continue;

		const existing = await prisma.orm.public.SeasonFinal.where({ puuid, season, queue }).first();
		if (existing?.source === 'manual') {
			summary.keptManual++;
			continue;
		}

		const data = { tier: final.tier, division: final.division, lp: final.lp, source: 'auto', finalizedAt: new Date() };
		await prisma.orm.public.SeasonFinal.upsert({
			create: { puuid, season, queue, ...data },
			update: data
		});

		if (final.tier === UNRANKED) summary.unranked++;
		else summary.finalized++;
	}

	log.info(`Season ${season} cerrada: ${summary.finalized} con rango, ${summary.unranked} sin rango, ${summary.keptManual} cargadas a mano.`);
	return summary;
}

export interface SeasonSync {
	flipped: boolean;
	from?: number;
	to?: number;
	summary?: FinalizeSummary;
}

/**
 * Mira el parche de Data Dragon: si su número mayor es más nuevo que la season actual, cierra la season vieja y pasa a la nueva.
 * Cualquier salto cuenta (17, 18, 19...). Subir de rango después del cambio ya no entra en la season cerrada.
 */
export async function syncSeason(): Promise<SeasonSync> {
	const patch = await latestPatch();
	const major = patch ? seasonOfPatch(patch) : null;
	if (!patch || major === null) return { flipped: false };

	const current = await getCurrentSeason();
	if (major <= current) return { flipped: false };

	// Se cierra primero: si falla, la season no avanza y se reintenta en la próxima revisión.
	const summary = await finalizeSeason(current);
	await advanceSeason(major, patch);
	log.info(`Season nueva: ${current} -> ${major} (parche ${patch}).`);
	return { flipped: true, from: current, to: major, summary };
}
