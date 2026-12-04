import { championDisplayNames, championKeysById } from '../ddragon.js';
import { createLogger } from '../logger.js';
import { dataDragonVersion } from '../profile/assets.js';
import { riotClient } from '../riot/client.js';
import type { ChampionRef } from './types.js';

const log = createLogger('challenges');
const ROTATION_TTL_MS = 6 * 60 * 60 * 1_000;

let rotationCache: { at: number; ids: ReadonlySet<number> } | null = null;

/** Todos los campeones del juego, con el nombre del archivo del ícono. */
export async function loadChampionPool(): Promise<ChampionRef[]> {
	const version = await dataDragonVersion();
	const [keys, names] = await Promise.all([championKeysById(version), championDisplayNames(version)]);
	return [...keys.entries()].map(([id, key]) => ({ id, key, name: names.get(key) ?? key }));
}

/** IDs de la rotación gratuita de la semana, o `null` si Riot no respondió. */
async function loadRotationIds(): Promise<ReadonlySet<number> | null> {
	if (rotationCache && Date.now() - rotationCache.at < ROTATION_TTL_MS) return rotationCache.ids;
	try {
		const rotation = await riotClient.getChampionRotation('LAS');
		rotationCache = { at: Date.now(), ids: new Set(rotation.freeChampionIds) };
		return rotationCache.ids;
	} catch (error) {
		log.warn(`No pude leer la rotación gratuita: ${String(error)}`);
		return rotationCache?.ids ?? null;
	}
}

/**
 * Campeones entre los que elegir el de la semana: los de la rotación gratuita, para que cualquiera pueda
 * jugarlo. Si no se puede leer la rotación, se usa el catálogo completo.
 */
export async function loadFreeChampions(): Promise<ChampionRef[]> {
	const [pool, rotation] = await Promise.all([loadChampionPool(), loadRotationIds()]);
	if (!rotation || rotation.size === 0) return pool;
	const free = pool.filter((champion) => rotation.has(champion.id));
	return free.length > 0 ? free : pool;
}
