import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { ASSETS_DIR, remoteImageAny } from '../profile/assets.js';

/**
 * Arte de campeón para los banners. Primero el que está en assets/lol/champions/ (lo deja scripts/sync-champion-art.mjs:
 * splash "centered" de Community Dragon, o el de Data Dragon cuando no estaba ahí) y, si falta, el splash de Data Dragon por red.
 */
const ART_DIR = join(ASSETS_DIR, 'lol', 'champions');
const CENTERED_SOURCE = 'cdragon-centered';
const MANIFEST_RECHECK_MS = 60_000;
const MAX_CACHED_FILES = 400;

export interface ChampionArt {
	/** Imagen lista para meter en el SVG (data URI). */
	href: string;
	/** `true` si es el recorte centrado de Riot; `false` si es el splash original, donde el campeón puede estar en cualquier lado. */
	centered: boolean;
}

interface Manifest {
	champions?: Record<string, { source?: string }>;
}

let manifest: { loadedAt: number; value: Promise<Manifest> } | null = null;
const files = new Map<string, Promise<string | null>>();

function loadManifest(): Promise<Manifest> {
	// Si todavía no hay manifest (no se corrió el sync) se vuelve a mirar cada tanto, para no necesitar reiniciar el bot.
	if (manifest && Date.now() - manifest.loadedAt < MANIFEST_RECHECK_MS) return manifest.value;

	const value = readFile(join(ART_DIR, 'manifest.json'), 'utf8')
		.then((raw) => JSON.parse(raw) as Manifest)
		.catch((): Manifest => ({}));
	manifest = { loadedAt: Date.now(), value };
	return value;
}

function readLocal(key: string): Promise<string | null> {
	const cached = files.get(key);
	if (cached) return cached;

	if (files.size >= MAX_CACHED_FILES) files.clear();
	const value = readFile(join(ART_DIR, `${key}.jpg`))
		.then((buffer) => `data:image/jpeg;base64,${buffer.toString('base64')}`)
		.catch(() => null);
	files.set(key, value);
	return value;
}

/** `null` si no hay arte en ningún lado (el banner se dibuja con el ícono o, sin eso, solo con el nombre). */
export async function championArt(key: string, fallbackUrl: string): Promise<ChampionArt | null> {
	// Las keys vienen de Data Dragon (solo letras y números); se valida igual porque se usan para armar una ruta.
	if (/^[A-Za-z0-9]+$/.test(key)) {
		const entry = (await loadManifest()).champions?.[key];
		if (entry) {
			const href = await readLocal(key);
			if (href) return { href, centered: entry.source === CENTERED_SOURCE };
		}
	}

	const remote = await remoteImageAny([fallbackUrl]);
	return remote ? { href: remote, centered: false } : null;
}
