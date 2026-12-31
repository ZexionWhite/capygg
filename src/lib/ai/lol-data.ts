import { championDisplayNames } from '../ddragon.js';
import { dataDragonVersion } from '../profile/assets.js';
import { instrumentedFetch } from '../riot/fetch.js';

export interface ChampionRef {
	key: string;
	name: string;
}

/** Apodos de uso común que no coinciden con el nombre. */
const ALIASES: Record<string, string> = {
	mf: 'MissFortune',
	tf: 'TwistedFate',
	j4: 'JarvanIV',
	ww: 'Warwick',
	mundo: 'DrMundo',
	lb: 'Leblanc',
	asol: 'AurelionSol',
	gp: 'Gangplank',
	cass: 'Cassiopeia',
	heca: 'Hecarim',
	trynd: 'Tryndamere',
	vlad: 'Vladimir',
	xin: 'XinZhao',
	kassa: 'Kassadin',
	morde: 'Mordekaiser',
	panth: 'Pantheon',
	renek: 'Renekton',
	sera: 'Seraphine',
	nid: 'Nidalee',
	malza: 'Malzahar',
	kata: 'Katarina'
};

export const normalizeText = (value: string): string =>
	value
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9]/g, '');

interface ChampionIndex {
	version: string;
	byName: Map<string, ChampionRef>;
}

let indexCache: { at: number; value: Promise<ChampionIndex | null> } | null = null;

async function championIndex(): Promise<ChampionIndex | null> {
	if (indexCache && Date.now() - indexCache.at < 60 * 60_000) return indexCache.value;

	const value = (async (): Promise<ChampionIndex | null> => {
		const version = await dataDragonVersion();
		const names = await championDisplayNames(version);
		if (names.size === 0) return null;

		const byName = new Map<string, ChampionRef>();
		for (const [key, name] of names) {
			const ref = { key, name };
			byName.set(normalizeText(name), ref);
			byName.set(normalizeText(key), ref);
		}
		for (const [alias, key] of Object.entries(ALIASES)) {
			const ref = names.has(key) ? { key, name: names.get(key)! } : null;
			if (ref) byName.set(alias, ref);
		}
		return { version, byName };
	})().catch(() => null);

	indexCache = { at: Date.now(), value };
	// Si no se pudo armar, se vuelve a intentar enseguida.
	void value.then((result) => {
		if (!result && indexCache?.value === value) indexCache = null;
	});
	return value;
}

/** Campeón por nombre (con o sin tildes, espacios o apóstrofes: "kai'sa", "Lee Sin", "wukong"). */
export async function resolveChampion(query: string): Promise<ChampionRef | null> {
	const index = await championIndex();
	if (!index) return null;

	const wanted = normalizeText(query);
	if (wanted.length < 2) return null;

	const exact = index.byName.get(wanted);
	if (exact) return exact;

	// Un solo campeón cuyo nombre empiece así (por ejemplo "yas" -> Yasuo).
	const starts = new Map<string, ChampionRef>();
	for (const [name, ref] of index.byName) if (name.startsWith(wanted)) starts.set(ref.key, ref);
	return starts.size === 1 ? [...starts.values()][0]! : null;
}

/** Campeones nombrados en un texto, en orden de aparición y sin repetir. Mira palabras sueltas y de a dos o tres ("lee sin"). */
export async function findChampions(text: string, max: number): Promise<ChampionRef[]> {
	const index = await championIndex();
	if (!index || max <= 0) return [];

	const words = text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.split(/[^a-z0-9']+/)
		.filter(Boolean);

	const found = new Map<string, ChampionRef>();
	for (let i = 0; i < words.length && found.size < max; i++) {
		for (let size = 3; size >= 1; size--) {
			if (i + size > words.length) continue;
			const candidate = normalizeText(words.slice(i, i + size).join(''));
			if (candidate.length < 3 && !(size === 1 && index.byName.has(candidate) && ALIASES[candidate])) continue;

			const ref = index.byName.get(candidate);
			if (ref) {
				found.set(ref.key, ref);
				i += size - 1;
				break;
			}
		}
	}
	return [...found.values()];
}

/* -------------------------------------------------------------------------- */
/*  Datos oficiales (Data Dragon)                                              */
/* -------------------------------------------------------------------------- */

const factsCache = new Map<string, { at: number; value: Promise<string | null> }>();

const clean = (value: unknown, max: number): string => {
	const text = String(value ?? '')
		.replace(/<br\s*\/?>/gi, ' ')
		.replace(/<[^>]*>/g, '')
		.replace(/\{\{[^}]*\}\}/g, '?')
		.replace(/\s+/g, ' ')
		.trim();
	return text.length > max ? `${text.slice(0, max - 1).trimEnd()}…` : text;
};

interface SpellJson {
	name?: string;
	description?: string;
	cooldownBurn?: string;
	rangeBurn?: string;
}

/**
 * Resumen de las habilidades de un campeón en el parche actual (nombre, descripción corta, cooldown y rango).
 * Es la base para hablar de matchups con datos de verdad y no de memoria.
 */
export async function championFacts(champion: ChampionRef): Promise<string | null> {
	const version = await dataDragonVersion();
	const cacheKey = `${version}:${champion.key}`;
	const cached = factsCache.get(cacheKey);
	if (cached && Date.now() - cached.at < 6 * 60 * 60_000) return cached.value;

	const value = (async (): Promise<string | null> => {
		try {
			const response = await instrumentedFetch(`https://ddragon.leagueoflegends.com/cdn/${version}/data/en_US/champion/${champion.key}.json`, { signal: AbortSignal.timeout(8_000) });
			if (!response.ok) return null;

			const json = (await response.json()) as { data?: Record<string, { title?: string; tags?: string[]; passive?: { name?: string; description?: string }; spells?: SpellJson[] }> };
			const data = json.data?.[champion.key];
			if (!data) return null;

			const slots = ['Q', 'W', 'E', 'R'];
			const lines = [`${champion.name} (${clean(data.title, 40)}) · clases: ${(data.tags ?? []).join('/') || '?'} · parche ${version}`];
			if (data.passive?.name) lines.push(`Pasiva — ${clean(data.passive.name, 40)}: ${clean(data.passive.description, 170)}`);
			(data.spells ?? []).slice(0, 4).forEach((spell, index) => {
				const stats = [spell.cooldownBurn ? `CD ${spell.cooldownBurn}s` : null, spell.rangeBurn && spell.rangeBurn !== '0' ? `rango ${spell.rangeBurn}` : null].filter(Boolean).join(', ');
				lines.push(`${slots[index]} — ${clean(spell.name, 40)}${stats ? ` (${stats})` : ''}: ${clean(spell.description, 150)}`);
			});
			return lines.join('\n');
		} catch {
			return null;
		}
	})();

	factsCache.set(cacheKey, { at: Date.now(), value });
	void value.then((result) => {
		if (result === null) factsCache.delete(cacheKey);
	});
	return value;
}

/* -------------------------------------------------------------------------- */
/*  Ítems y runas (Data Dragon)                                                */
/* -------------------------------------------------------------------------- */

export interface ItemEntry {
	id: number;
	name: string;
	plaintext: string;
	description: string;
	gold: number;
	from: number[];
}

export interface RuneEntry {
	id: number;
	name: string;
	description: string;
	/** Nombre del árbol (Dominación, Precisión...). `null` en los propios árboles. */
	tree: string | null;
}

const DAY_6H = 6 * 60 * 60_000;
const itemsCache = new Map<string, { at: number; value: Promise<Map<number, ItemEntry>> }>();
const runesCache = new Map<string, { at: number; value: Promise<Map<number, RuneEntry>> }>();

async function ddragonJson(path: string, version?: string): Promise<unknown> {
	const selectedVersion = version ?? (await dataDragonVersion());
	const response = await instrumentedFetch(`https://ddragon.leagueoflegends.com/cdn/${selectedVersion}/data/es_AR/${path}`, { signal: AbortSignal.timeout(10_000) });
	if (response.ok) return response.json();

	// Si no hay textos en castellano de Argentina se usan los de inglés, que siempre existen.
	const fallback = await instrumentedFetch(`https://ddragon.leagueoflegends.com/cdn/${selectedVersion}/data/en_US/${path}`, { signal: AbortSignal.timeout(10_000) });
	if (!fallback.ok) throw new Error(`HTTP ${fallback.status}`);
	return fallback.json();
}

async function items(version?: string): Promise<Map<number, ItemEntry>> {
	const selectedVersion = version ?? (await dataDragonVersion());
	const cached = itemsCache.get(selectedVersion);
	if (cached && Date.now() - cached.at < DAY_6H) return cached.value;

	const value = (async () => {
		const json = (await ddragonJson('item.json', selectedVersion)) as { data?: Record<string, { name?: string; plaintext?: string; description?: string; gold?: { total?: number }; from?: string[] }> };
		const map = new Map<number, ItemEntry>();
		for (const [key, item] of Object.entries(json.data ?? {})) {
			const id = Number(key);
			if (Number.isInteger(id) && item.name) map.set(id, { id, name: item.name, plaintext: clean(item.plaintext, 160), description: clean(item.description, 420), gold: item.gold?.total ?? 0, from: (item.from ?? []).map(Number).filter(Number.isInteger) });
		}
		return map;
	})();

	itemsCache.set(selectedVersion, { at: Date.now(), value });
	value.catch(() => {
		if (itemsCache.get(selectedVersion)?.value === value) itemsCache.delete(selectedVersion);
	});
	return value;
}

async function runes(version?: string): Promise<Map<number, RuneEntry>> {
	const selectedVersion = version ?? (await dataDragonVersion());
	const cached = runesCache.get(selectedVersion);
	if (cached && Date.now() - cached.at < DAY_6H) return cached.value;

	const value = (async () => {
		const json = (await ddragonJson('runesReforged.json', selectedVersion)) as Array<{ id: number; name: string; slots?: Array<{ runes?: Array<{ id: number; name: string; shortDesc?: string; longDesc?: string }> }> }>;
		const map = new Map<number, RuneEntry>();
		for (const tree of Array.isArray(json) ? json : []) {
			map.set(tree.id, { id: tree.id, name: tree.name, description: '', tree: null });
			for (const slot of tree.slots ?? []) for (const rune of slot.runes ?? []) map.set(rune.id, { id: rune.id, name: rune.name, description: clean(rune.shortDesc || rune.longDesc, 300), tree: tree.name });
		}
		return map;
	})();

	runesCache.set(selectedVersion, { at: Date.now(), value });
	value.catch(() => {
		if (runesCache.get(selectedVersion)?.value === value) runesCache.delete(selectedVersion);
	});
	return value;
}

export async function itemName(id: number | null | undefined, version?: string | null): Promise<string | null> {
	if (!id || version === null) return null;
	return (await items(version).catch(() => null))?.get(id)?.name ?? null;
}

export async function runeName(id: number | null | undefined, version?: string | null): Promise<string | null> {
	if (!id || version === null) return null;
	return (await runes(version).catch(() => null))?.get(id)?.name ?? null;
}

function lookupByName<T extends { name: string }>(entries: Iterable<T>, query: string): T | null {
	const wanted = normalizeText(query);
	if (wanted.length < 2) return null;

	const all = [...entries];
	const exact = all.find((entry) => normalizeText(entry.name) === wanted);
	if (exact) return exact;

	const partial = all.filter((entry) => normalizeText(entry.name).includes(wanted));
	return partial.length === 1 ? partial[0]! : null;
}

export async function findItem(query: string): Promise<ItemEntry | null> {
	return lookupByName((await items().catch(() => new Map<number, ItemEntry>())).values(), query);
}

export async function findRune(query: string): Promise<RuneEntry | null> {
	return lookupByName((await runes().catch(() => new Map<number, RuneEntry>())).values(), query);
}

export async function itemFacts(item: ItemEntry): Promise<string> {
	const catalog = await items().catch(() => new Map<number, ItemEntry>());
	const parts = item.from.map((id) => catalog.get(id)?.name).filter(Boolean);
	return [`${item.name} · ${item.gold} de oro${parts.length > 0 ? ` · se arma con: ${parts.join(' + ')}` : ''}`, item.plaintext, item.description].filter(Boolean).join('\n');
}

export function runeFacts(rune: RuneEntry): string {
	return `${rune.name}${rune.tree ? ` (${rune.tree})` : ' (árbol de runas)'}${rune.description ? `: ${rune.description}` : ''}`;
}
