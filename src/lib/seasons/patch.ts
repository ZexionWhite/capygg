import { createLogger } from '../logger.js';
import { instrumentedFetch } from '../riot/fetch.js';

const log = createLogger('seasons');

const VERSIONS_URL = 'https://ddragon.leagueoflegends.com/api/versions.json';
/** Corto a propósito: el cambio de season se detecta por la versión, y la caché general de Data Dragon dura 6 horas. */
const TTL_MS = 5 * 60_000;
const TIMEOUT_MS = 8_000;

let cache: { at: number; patch: string | null } | null = null;

/**
 * Season = número mayor de la versión de Data Dragon: `16.24.1` es la season 16 (2026). En las notas de parche es 26.24,
 * pero Data Dragon cuenta desde 10 menos. Se compara siempre como número (16.9 y 16.10 son distintos, y 17 > 16).
 */
export function seasonOfPatch(patch: string): number | null {
	const major = Number.parseInt(patch.split('.')[0] ?? '', 10);
	return Number.isInteger(major) && major > 0 ? major : null;
}

/** Versión más nueva de Data Dragon. Si no responde, se usa la última conocida (o `null` si nunca respondió). */
export async function latestPatch(): Promise<string | null> {
	if (cache && Date.now() - cache.at < TTL_MS) return cache.patch;

	try {
		const response = await instrumentedFetch(VERSIONS_URL, { signal: AbortSignal.timeout(TIMEOUT_MS) });
		if (!response.ok) throw new Error(`HTTP ${response.status}`);

		const versions = (await response.json()) as unknown;
		const first = Array.isArray(versions) ? versions[0] : null;
		if (typeof first !== 'string' || seasonOfPatch(first) === null) throw new Error('respuesta inesperada');

		cache = { at: Date.now(), patch: first };
	} catch (error) {
		log.warn(`No pude leer la versión de Data Dragon: ${String(error)}`);
		// Se reintenta en un minuto, no en cada llamada.
		cache = { at: Date.now() - TTL_MS + 60_000, patch: cache?.patch ?? null };
	}

	return cache.patch;
}
