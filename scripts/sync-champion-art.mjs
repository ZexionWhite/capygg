import { existsSync } from 'node:fs';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT_DIR = process.env.CHAMPION_ART_DIR ?? join(root, 'assets', 'lol', 'champions');
const CDRAGON_BASE = (process.env.CDRAGON_BASE ?? 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default').replace(/\/$/, '');
const DDRAGON_BASE = (process.env.DDRAGON_BASE ?? 'https://ddragon.leagueoflegends.com').replace(/\/$/, '');

const OUTPUT_WIDTH = 810;
const JPEG_QUALITY = 82;
const CONCURRENCY = 6;
const TIMEOUT_MS = 20_000;
const RETRIES = 2;
const MIN_SIDE = 300;

const SOURCE_CENTERED = 'cdragon-centered';
const SOURCE_DDRAGON = 'ddragon-splash';

const args = process.argv.slice(2);
const force = args.includes('--force');
const only = new Set((args.find((arg) => arg.startsWith('--only='))?.slice('--only='.length) ?? '').split(',').map((name) => name.trim()).filter(Boolean));

/* --------------------------------- red ---------------------------------- */

/** `null` si el recurso no existe (404); tira error si falla de otra forma después de reintentar. */
async function download(url) {
	let lastError;
	for (let attempt = 0; attempt <= RETRIES; attempt++) {
		const controller = new AbortController();
		const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
		try {
			const response = await fetch(url, { signal: controller.signal });
			if (response.status === 404) return null;
			if (!response.ok) throw new Error(`HTTP ${response.status}`);
			return Buffer.from(await response.arrayBuffer());
		} catch (error) {
			lastError = error;
		} finally {
			clearTimeout(timer);
		}
		await new Promise((resolve) => setTimeout(resolve, 500 * (attempt + 1)));
	}
	throw new Error(`${url}: ${lastError instanceof Error ? lastError.message : String(lastError)}`);
}

async function downloadJson(url) {
	const buffer = await download(url);
	if (!buffer) throw new Error(`${url}: no existe`);
	return JSON.parse(buffer.toString('utf8'));
}

/** Valida que sea una imagen usable y la deja al tamaño de los banners. */
async function toBannerJpeg(buffer) {
	const image = sharp(buffer);
	const { width = 0, height = 0 } = await image.metadata();
	if (width < MIN_SIDE || height < MIN_SIDE) throw new Error(`imagen demasiado chica (${width}x${height})`);
	return image.resize({ width: OUTPUT_WIDTH, withoutEnlargement: true }).jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer();
}

/* ------------------------- Community Dragon ----------------------------- */

/** `/lol-game-data/assets/ASSETS/...` (como lo informa skins.json) -> URL pública de Community Dragon (todo en minúsculas). */
function cdragonUrl(path) {
	const prefix = '/lol-game-data/assets/';
	if (typeof path !== 'string' || !path.startsWith(prefix)) return null;
	return `${CDRAGON_BASE}/${path.slice(prefix.length).toLowerCase()}`;
}

/** El splash "centered" y no el "uncentered". Se confirma por el nombre del archivo para no mezclarlos. */
const isCentered = (url) => /centered/i.test(url) && !/uncentered/i.test(url);

/* -------------------------------- main ---------------------------------- */

const manifestPath = join(OUT_DIR, 'manifest.json');
const previous = existsSync(manifestPath) ? JSON.parse(await readFile(manifestPath, 'utf8')) : { champions: {} };
const entries = { ...(previous.champions ?? {}) };

await mkdir(OUT_DIR, { recursive: true });

const versions = await downloadJson(`${DDRAGON_BASE}/api/versions.json`);
const version = versions[0];
const championList = await downloadJson(`${DDRAGON_BASE}/cdn/${version}/data/en_US/champion.json`);
const champions = Object.values(championList.data).map((champion) => ({ key: champion.id, numericId: Number(champion.key) }));

let skins = null;
try {
	skins = await downloadJson(`${CDRAGON_BASE}/v1/skins.json`);
} catch (error) {
	console.warn(`! No pude leer skins.json de Community Dragon (${error.message}). Se usa Data Dragon para todo.`);
}

const results = { centered: [], fallback: [], kept: [], skipped: [], failed: [] };

async function save(key, buffer, source) {
	const file = join(OUT_DIR, `${key}.jpg`);
	const temporary = `${file}.tmp`;
	await writeFile(temporary, await toBannerJpeg(buffer));
	await rename(temporary, file);
	entries[key] = { source };
}

async function syncChampion({ key, numericId }) {
	const current = entries[key];
	const hasFile = existsSync(join(OUT_DIR, `${key}.jpg`));
	const selected = only.size === 0 || only.has(key);

	if (!selected) return;
	if (!force && hasFile && current?.source === SOURCE_CENTERED) return results.skipped.push(key);

	// 1) Community Dragon, splash centrado
	let centeredError = null;
	const url = cdragonUrl(skins?.[String(numericId * 1000)]?.splashPath);
	if (url && isCentered(url)) {
		try {
			const buffer = await download(url);
			if (buffer) {
				await save(key, buffer, SOURCE_CENTERED);
				return results.centered.push(key);
			}
		} catch (error) {
			centeredError = error;
		}
	}

	// Ya tenía el de Data Dragon y Community Dragon sigue sin tenerlo: se conserva (salvo --force).
	if (!force && hasFile && current?.source === SOURCE_DDRAGON) return results.kept.push(key);

	// 2) Data Dragon (sin centrar)
	try {
		const buffer = await download(`${DDRAGON_BASE}/cdn/img/champion/splash/${key}_0.jpg`);
		if (!buffer) throw new Error('no existe en Data Dragon');
		await save(key, buffer, SOURCE_DDRAGON);
		results.fallback.push(key);
	} catch (error) {
		results.failed.push(`${key} (${centeredError ? `CDragon: ${centeredError.message}; ` : ''}DDragon: ${error.message})`);
	}
}

const queue = [...champions];
await Promise.all(
	Array.from({ length: CONCURRENCY }, async () => {
		while (queue.length > 0) await syncChampion(queue.shift());
	})
);

// Manifest ordenado y sin fechas: así el diff de git solo cambia cuando cambia algo de verdad.
const sorted = Object.fromEntries(Object.entries(entries).sort(([left], [right]) => left.localeCompare(right)));
const manifest = `${JSON.stringify({ ddragonVersion: version, champions: sorted }, null, '\t')}\n`;
if (!existsSync(manifestPath) || (await readFile(manifestPath, 'utf8')) !== manifest) await writeFile(manifestPath, manifest);

console.log(`Data Dragon ${version} · ${champions.length} campeones`);
console.log(`  centrados (Community Dragon): ${results.centered.length}`);
console.log(`  ya estaban al día:            ${results.skipped.length}`);
console.log(`  Data Dragon (sin centrar):    ${results.fallback.length}${results.fallback.length ? ` -> ${results.fallback.join(', ')}` : ''}`);
if (results.kept.length) console.log(`  se conservaron (sin novedades): ${results.kept.length}`);

if (results.centered.length + results.skipped.length === 0 && results.fallback.length > 0) {
	console.warn('! Ningún campeón salió de Community Dragon. Si no es lo esperado, revisá CDRAGON_BASE y la estructura de skins.json.');
}
if (results.failed.length) {
	console.error(`\nSin arte (${results.failed.length}):\n  ${results.failed.join('\n  ')}`);
	process.exitCode = 1;
}
