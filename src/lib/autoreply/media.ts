import { readdir, stat } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { createLogger } from '../logger.js';
import { ASSETS_DIR } from '../profile/assets.js';
import { AUTOREPLY } from './config.js';
import { ShuffleBag } from './cooldowns.js';
import type { MediaKind } from './rules.js';
import { instrumentedFetch } from '../riot/fetch.js';

const log = createLogger('autoreply');

export type MediaPick = { type: 'file'; path: string; name: string } | { type: 'url'; url: string };

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const FOLDERS: Record<MediaKind, string> = { meme: 'memes', emote: 'emotes' };

interface FolderListing {
	at: number;
	bag: ShuffleBag<string>;
	count: number;
}

const listings = new Map<MediaKind, FolderListing>();

/**
 * Archivos de `assets/memes` o `assets/emotes`. Solo se guardan las RUTAS (nunca el contenido de las imágenes)
 * y se vuelven a leer cada tanto, así que se pueden agregar archivos con el bot andando.
 */
async function localFile(kind: MediaKind, rng: () => number): Promise<MediaPick | null> {
	const now = Date.now();
	let listing = listings.get(kind);

	if (!listing || now - listing.at > AUTOREPLY.assetListingTtlMs) {
		const folder = join(ASSETS_DIR, FOLDERS[kind]);
		const files: string[] = [];

		try {
			for (const name of await readdir(folder)) {
				if (!IMAGE_EXTENSIONS.has(extname(name).toLowerCase())) continue;
				const path = join(folder, name);
				const info = await stat(path).catch(() => null);
				if (info?.isFile() && info.size > 0 && info.size <= AUTOREPLY.maxAttachmentBytes) files.push(path);
			}
		} catch {
			// La carpeta todavía no existe: es válido, se usa el respaldo.
		}

		if (listing) listing.bag.replaceItems(files);
		else listing = { at: now, bag: new ShuffleBag(files), count: files.length };
		listing.at = now;
		listing.count = files.length;
		listings.set(kind, listing);
	}

	const path = listing.bag.next(rng);
	return path ? { type: 'file', path, name: path.split(/[\\/]/).pop() ?? 'imagen.png' } : null;
}

/* ------------------------- Respaldo de emotes (CDragon) ------------------------ */

const CDRAGON_BASE = 'https://raw.communitydragon.org/latest/plugins/rcp-be-lol-game-data/global/default';
const EMOTES_URL = `${CDRAGON_BASE}/v1/summoner-emotes.json`;
const EMOTES_TTL_MS = 6 * 60 * 60_000;
const EMOTES_RETRY_MS = 15 * 60_000;

let emoteUrls: { at: number; ttl: number; bag: ShuffleBag<string> } | null = null;
let emoteLoading: Promise<void> | null = null;

/** CDragon guarda rutas tipo `/lol-game-data/assets/ASSETS/...` y sirve los archivos en minúsculas bajo `plugins/.../default/`. */
function toCdragonUrl(path: string): string {
	return `${CDRAGON_BASE}/${path.replace(/^\/lol-game-data\/assets\//i, '').toLowerCase()}`;
}

async function loadEmoteUrls(): Promise<void> {
	try {
		const response = await instrumentedFetch(EMOTES_URL, { signal: AbortSignal.timeout(4_000) });
		if (!response.ok) throw new Error(`HTTP ${response.status}`);

		const data = (await response.json()) as unknown;
		const urls = Array.isArray(data)
			? data
					.map((entry) => (entry && typeof entry === 'object' ? (entry as { inventoryIcon?: unknown }).inventoryIcon : null))
					.filter((icon): icon is string => typeof icon === 'string' && icon.length > 0)
					.map(toCdragonUrl)
			: [];

		// Solo se guardan las URLs (unos pocos KB), no el JSON completo.
		emoteUrls = { at: Date.now(), ttl: urls.length ? EMOTES_TTL_MS : EMOTES_RETRY_MS, bag: new ShuffleBag(urls) };
	} catch (error) {
		log.debug('No pude traer los emotes de CommunityDragon.', error);
		emoteUrls = { at: Date.now(), ttl: EMOTES_RETRY_MS, bag: new ShuffleBag<string>([]) };
	}
}

async function cdragonEmote(rng: () => number): Promise<MediaPick | null> {
	if (!emoteUrls || Date.now() - emoteUrls.at > emoteUrls.ttl) {
		emoteLoading ??= loadEmoteUrls().finally(() => {
			emoteLoading = null;
		});
		await emoteLoading;
	}

	const url = emoteUrls?.bag.next(rng);
	return url ? { type: 'url', url } : null;
}

/** Una imagen al azar del tipo pedido, o `null` si no hay ninguna (en ese caso el bot contesta solo con texto). */
export async function pickMedia(kind: MediaKind, rng: () => number = Math.random): Promise<MediaPick | null> {
	const local = await localFile(kind, rng);
	if (local) return local;
	return kind === 'emote' ? cdragonEmote(rng) : null;
}
