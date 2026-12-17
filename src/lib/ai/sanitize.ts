/**
 * Última barrera antes de publicar lo que escribió la IA. Nada de lo que el modelo diga se manda tal cual:
 * se sacan menciones, links no pedidos y restos del razonamiento, se pasan los `:emotes:` a los reales del
 * servidor y se descarta todo lo que toque una línea roja (en ese caso el bot contesta con las reglas de siempre).
 */

export interface FinalReply {
	text: string;
	/** Meme o emote pedido con `[[meme]]`, `[[meme:nombre]]` o `[[emote]]`. */
	media: { kind: 'meme' | 'emote'; name?: string } | null;
}

export interface SanitizeOptions {
	/** Emotes del servidor: nombre en minúsculas -> `<:nombre:id>`. */
	emojis: ReadonlyMap<string, string>;
	/** Links que sí se pueden mostrar (los que salieron de una búsqueda de esta respuesta). */
	allowedUrls: ReadonlySet<string>;
	maxChars: number;
}

const normalize = (value: string): string =>
	value
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');

/**
 * Lo que no se publica nunca: insultos a grupos de personas, incitación a hacerse daño y amenazas graves.
 * Es una red de contención por si el modelo se desvía; el límite real está en el prompt.
 */
const BLOCKED: readonly RegExp[] = [
	/\bnegr[oa]s? de mierda\b/,
	/\b(judi[oa]|mor[oa]|indi[oa]|gitan[oa]|boliviano|paragua[yi][oa]|peruano)s? de mierda\b/,
	/\b(mongolic[oa]s?|mogolic[oa]s?)\b/,
	/\bretrasad[oa]s? mentales?\b/,
	/\b(mari[ck]on(es)?|trolos?|travelos?|tortilleras?)\b/,
	/\bnigg(?:er|a)s?\b/,
	/\bfagg?ots?\b/,
	/\bchinks?\b/,
	/\b(matate|matense|suicidate|suicidense|ahorcate|cortate las venas)\b/,
	/\btirate (de|desde) (un|el|la) (puente|balcon|edificio|terraza)\b/,
	/\bojala (te )?(mueras|te mueras|te mate|te maten)\b/,
	/\b(violar|violarte|violarlo|violarla|violen|violalo|violala)\b/
];

export function isBlocked(text: string): boolean {
	const normalized = normalize(text);
	return BLOCKED.some((pattern) => pattern.test(normalized));
}

const MEDIA_TOKEN = /\[\[\s*(meme|emote)\s*(?::\s*([^\]\n]{1,60}?))?\s*\]\]/gi;

function urlKey(raw: string): string | null {
	try {
		const url = new URL(raw.replace(/[)\]>.,;!?'"]+$/, ''));
		return `${url.origin}${url.pathname}`.replace(/\/$/, '');
	} catch {
		return null;
	}
}

export function finalizeReply(raw: string, options: SanitizeOptions): FinalReply | null {
	let text = raw
		// Restos del razonamiento, cerrados o sin cerrar.
		.replace(/<think>[\s\S]*?<\/think>/gi, '')
		.replace(/<think>[\s\S]*$/i, '')
		.replace(/```[\s\S]*?```/g, '')
		.trim();

	// Pedidos de meme o emote: se toma el primero y se sacan todos del texto.
	let media: FinalReply['media'] = null;
	text = text.replace(MEDIA_TOKEN, (_match, kind: string, name?: string) => {
		media ??= { kind: kind.toLowerCase() as 'meme' | 'emote', ...(name?.trim() ? { name: name.trim() } : {}) };
		return '';
	});

	// Menciones: ni a todos, ni a roles, ni a personas (el bot nombra a la gente con su nombre, sin @).
	text = text
		.replace(/@(everyone|here)\b/gi, '$1')
		.replace(/<@[!&]?\d+>/g, '')
		.replace(/<#\d+>/g, '')
		.replace(/@(?=\w)/g, '');

	// Links: solo los que vinieron de la búsqueda, y sin que Discord arme la vista previa.
	const allowed = new Set([...options.allowedUrls].map((url) => urlKey(url)).filter((key): key is string => key !== null));
	text = text.replace(/https?:\/\/[^\s<>]+/g, (match) => {
		const key = urlKey(match);
		return key && allowed.has(key) ? `<${match.replace(/[)\]>.,;!?'"]+$/, '')}>` : '';
	});

	// Emotes del servidor: `:nombre:` -> el emoji real; los que no existen se sacan.
	text = text.replace(/:([a-zA-Z][a-zA-Z0-9_]{1,31}):/g, (_match, name: string) => options.emojis.get(name.toLowerCase()) ?? '');

	text = text
		.replace(/^#{1,6}\s+/gm, '')
		.replace(/[ \t]+\n/g, '\n')
		.replace(/\n{3,}/g, '\n\n')
		.replace(/[ \t]{2,}/g, ' ')
		.trim();

	if (isBlocked(text)) return null;

	if (text.length > options.maxChars) {
		const cut = text.slice(0, options.maxChars);
		const lastEnd = Math.max(cut.lastIndexOf('. '), cut.lastIndexOf('! '), cut.lastIndexOf('? '), cut.lastIndexOf('\n'));
		text = lastEnd > options.maxChars * 0.5 ? cut.slice(0, lastEnd + 1).trim() : `${cut.trimEnd()}…`;
	}

	if (!text && !media) return null;
	return { text, media };
}
