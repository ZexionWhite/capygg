import { container } from '@sapphire/framework';
import { latestPatch, seasonOfPatch } from './patch.js';

const STATE_ID = 1;
const CACHE_MS = 60_000;

let cached: { at: number; current: number } | null = null;

/** Season de respaldo si Data Dragon no responde la primera vez: el año calendario menos 2010 (2026 = 16). */
function fallbackSeason(now = new Date()): number {
	return now.getUTCFullYear() - 2010;
}

/**
 * Season actual del bot. La primera vez se toma de Data Dragon y queda guardada, sin cerrar nada: las seasons anteriores
 * simplemente no tienen datos. Después solo cambia con `advanceSeason` (cambio de parche o `/force-season-reset`).
 */
export async function getCurrentSeason(): Promise<number> {
	if (cached && Date.now() - cached.at < CACHE_MS) return cached.current;

	const { prisma } = container;
	let state = await prisma.seasonState.findUnique({ where: { id: STATE_ID } });

	if (!state) {
		const patch = await latestPatch();
		const current = (patch ? seasonOfPatch(patch) : null) ?? fallbackSeason();
		state = await prisma.seasonState.upsert({
			where: { id: STATE_ID },
			create: { id: STATE_ID, current, patch: patch ?? '' },
			update: {}
		});
	}

	cached = { at: Date.now(), current: state.current };
	return state.current;
}

/** Pasa a una season más nueva. No hace nada si `season` no es mayor que la actual. */
export async function advanceSeason(season: number, patch: string): Promise<void> {
	const current = await getCurrentSeason();
	if (season <= current) return;

	await container.prisma.seasonState.update({ where: { id: STATE_ID }, data: { current: season, patch, changedAt: new Date() } });
	cached = { at: Date.now(), current: season };
}
