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
