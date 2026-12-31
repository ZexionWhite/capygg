import { DATA_DRAGON_VERSION } from './constants.js';
import { instrumentedFetch } from './riot/fetch.js';

const VERSIONS_URL = 'https://ddragon.leagueoflegends.com/api/versions.json';
const REQUEST_TIMEOUT_MS = 4_000;
const VERSION_TTL_MS = 6 * 60 * 60_000;
const VERSION_RETRY_MS = 5 * 60_000;

let known = DATA_DRAGON_VERSION;
let cache: { value: Promise<string>; fetchedAt: number } | null = null;
let versionsCache: { value: Promise<string[]>; fetchedAt: number } | null = null;

/** Última versión conocida de Data Dragon, sin esperar a la red (arranca con `DATA_DRAGON_VERSION`). */
export function knownDataDragonVersion(): string {
	return known;
}

/** Última versión de Data Dragon (se consulta a Riot como máximo cada 6 h). Si Riot no responde usa la última conocida. */
export function dataDragonVersion(): Promise<string> {
	if (cache && Date.now() - cache.fetchedAt < VERSION_TTL_MS) return cache.value;

	const value = fetchLatestVersion().then((version) => {
		if (version) {
			known = version;
			return version;
		}

		// Reintenta antes si falló.
		if (cache) cache.fetchedAt = Date.now() - VERSION_TTL_MS + VERSION_RETRY_MS;
		return known;
	});
	cache = { value, fetchedAt: Date.now() };
	return value;
}

/** Data Dragon's closest available content version for a match's game patch. */
export async function dataDragonVersionForGame(gameVersion: string | null | undefined): Promise<string | null> {
	const patch = gameVersion?.match(/^(\d+\.\d+)(?:\.|$)/)?.[1];
	if (!patch) return null;

	if (!versionsCache || Date.now() - versionsCache.fetchedAt >= VERSION_TTL_MS) {
		const value = fetchVersionList();
		versionsCache = { value, fetchedAt: Date.now() };
		void value.then((versions) => {
			if (versions.length === 0 && versionsCache?.value === value) versionsCache.fetchedAt = Date.now() - VERSION_TTL_MS + VERSION_RETRY_MS;
		});
	}

	const versions = await versionsCache.value;
	return versions.find((version) => version.startsWith(`${patch}.`)) ?? null;
}

async function fetchLatestVersion(): Promise<string | null> {
	return (await fetchVersionList())[0] ?? null;
}

async function fetchVersionList(): Promise<string[]> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

	try {
		const response = await instrumentedFetch(VERSIONS_URL, { signal: controller.signal });
		if (!response.ok) return [];

		const list: unknown = await response.json();
		return Array.isArray(list) ? list.filter((value): value is string => typeof value === 'string' && /^\d+(\.\d+){1,3}$/.test(value)) : [];
	} catch {
		return [];
	} finally {
		clearTimeout(timeout);
	}
}

/* -------------------------------------------------------------------------- */
/*  Datos estáticos por versión: hechizos de invocador y nombres de campeones  */
/* -------------------------------------------------------------------------- */

const STATIC_RETRY_MS = 5 * 60_000;
const staticCache = new Map<string, Promise<Map<never, never>>>();

async function fetchJson(url: string): Promise<unknown> {
	const controller = new AbortController();
	const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS * 2);

	try {
		const response = await instrumentedFetch(url, { signal: controller.signal });
		return response.ok ? await response.json() : null;
	} catch {
		return null;
	} finally {
		clearTimeout(timeout);
	}
}

/** Cachea por versión. Si la carga falla (mapa vacío) se reintenta a los 5 min. */
function cachedStatic<K, V>(key: string, load: () => Promise<Map<K, V>>): Promise<Map<K, V>> {
	const existing = staticCache.get(key);
	if (existing) return existing as unknown as Promise<Map<K, V>>;

	const promise = load().then((result) => {
		if (result.size === 0) setTimeout(() => staticCache.delete(key), STATIC_RETRY_MS).unref();
		return result;
	});
	staticCache.set(key, promise as unknown as Promise<Map<never, never>>);
	return promise;
}

/** ID numérico del hechizo -> archivo de imagen (ej. 4 -> `SummonerFlash.png`). */
export function summonerSpellFiles(version: string): Promise<Map<number, string>> {
	return cachedStatic(`spells:${version}`, async () => {
		const files = new Map<number, string>();
		const json = (await fetchJson(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/summoner.json`)) as {
			data?: Record<string, { key?: string; image?: { full?: string } }>;
		} | null;

		for (const spell of Object.values(json?.data ?? {})) {
			const id = Number(spell.key);
			if (Number.isInteger(id) && spell.image?.full) files.set(id, spell.image.full);
		}
		return files;
	});
}

/** Id de Riot -> nombre para mostrar (ej. `MonkeyKing` -> `Wukong`, `AurelionSol` -> `Aurelion Sol`). */
export function championDisplayNames(version: string): Promise<Map<string, string>> {
	return cachedStatic(`champions:${version}`, async () => {
		const names = new Map<string, string>();
		const json = (await fetchJson(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`)) as {
			data?: Record<string, { id?: string; name?: string }>;
		} | null;

		for (const champion of Object.values(json?.data ?? {})) {
			if (champion.id && champion.name) names.set(champion.id, champion.name);
		}
		return names;
	});
}

/** ID numérico del campeón -> id de Data Dragon (ej. `62` -> `MonkeyKing`), que es el nombre del archivo de su ícono. */
export function championKeysById(version: string): Promise<Map<number, string>> {
	return cachedStatic(`champion-keys:${version}`, async () => {
		const keys = new Map<number, string>();
		const json = (await fetchJson(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`)) as {
			data?: Record<string, { id?: string; key?: string }>;
		} | null;

		for (const champion of Object.values(json?.data ?? {})) {
			const numeric = Number(champion.key);
			if (Number.isInteger(numeric) && champion.id) keys.set(numeric, champion.id);
		}
		return keys;
	});
}

/** ID numérico del campeón -> clases de Data Dragon (ej. `64` -> `["Assassin", "Fighter"]`). La primera es la principal. */
export function championTagsById(version: string): Promise<Map<number, string[]>> {
	return cachedStatic(`champion-tags:${version}`, async () => {
		const tags = new Map<number, string[]>();
		const json = (await fetchJson(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion.json`)) as {
			data?: Record<string, { key?: string; tags?: unknown }>;
		} | null;

		for (const champion of Object.values(json?.data ?? {})) {
			const numeric = Number(champion.key);
			if (Number.isInteger(numeric) && Array.isArray(champion.tags)) tags.set(numeric, champion.tags.filter((tag): tag is string => typeof tag === 'string'));
		}
		return tags;
	});
}
