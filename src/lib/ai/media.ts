import { readdir } from 'node:fs/promises';
import { extname, join } from 'node:path';
import { pickMedia, type MediaPick } from '../autoreply/media.js';
import { ASSETS_DIR } from '../profile/assets.js';
import { normalizeText } from './lol-data.js';

const IMAGE_EXTENSIONS = new Set(['.png', '.jpg', '.jpeg', '.gif', '.webp']);
const LISTING_TTL_MS = 5 * 60_000;
const MAX_NAMES_IN_PROMPT = 40;

interface MemeFile {
	name: string;
	path: string;
	normalized: string;
}

let listing: { at: number; files: MemeFile[] } | null = null;

async function memeFiles(): Promise<MemeFile[]> {
	if (listing && Date.now() - listing.at < LISTING_TTL_MS) return listing.files;

	const folder = join(ASSETS_DIR, 'memes');
	let files: MemeFile[] = [];
	try {
		const entries = await readdir(folder);
		files = entries
			.filter((entry) => IMAGE_EXTENSIONS.has(extname(entry).toLowerCase()))
			.map((entry) => {
				const name = entry.slice(0, entry.length - extname(entry).length);
				return { name, path: join(folder, entry), normalized: normalizeText(name) };
			});
	} catch {
		// Sin carpeta de memes no hay memes.
	}

	listing = { at: Date.now(), files };
	return files;
}

/** Nombres de los memes (sin extensión) para ofrecérselos al modelo. Si hay muchos, una muestra al azar. */
export async function memeNames(): Promise<string[]> {
	const names = (await memeFiles()).map((file) => file.name);
	if (names.length <= MAX_NAMES_IN_PROMPT) return names;
	return [...names].sort(() => Math.random() - 0.5).slice(0, MAX_NAMES_IN_PROMPT);
}

/**
 * El archivo que corresponde a lo que pidió el modelo. Con nombre busca ese meme (igual o parecido); si no existe, o no se
 * dio nombre, elige uno al azar. Los emotes salen de la carpeta de emotes o de los de LoL.
 */
export async function resolveMedia(request: { kind: 'meme' | 'emote'; name?: string }): Promise<MediaPick | null> {
	if (request.kind === 'meme' && request.name) {
		const wanted = normalizeText(request.name);
		const files = await memeFiles();
		const found = files.find((file) => file.normalized === wanted) ?? files.find((file) => wanted.length >= 3 && (file.normalized.includes(wanted) || wanted.includes(file.normalized)));
		if (found) return { type: 'file', path: found.path, name: found.name };
	}

	return pickMedia(request.kind);
}

/** Para las pruebas. */
export function resetMediaListing(): void {
	listing = null;
}
