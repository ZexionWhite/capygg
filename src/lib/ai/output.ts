/**
 * Lo que el modelo devuelve no se publica tal cual. Se le pide que escriba SOLO el mensaje final dentro de
 * `<respuesta>...</respuesta>` (y, si corresponde, `<silencio/>` o un bloque `<memoria>{...}</memoria>` que nunca se muestra).
 * Todo lo que quede fuera de las etiquetas se descarta, y además hay una segunda barrera por si el modelo ignora el formato:
 * detectar razonamiento filtrado ("the user is asking...", "el usuario quiere...") y respuestas cortadas.
 */

export interface ParsedOutput {
	kind: 'reply' | 'silence' | 'invalid';
	text: string;
	/** Contenido crudo del bloque `<memoria>` (se valida aparte), o `null`. */
	memory: string | null;
	/** Por qué no sirve, cuando `kind` es `invalid`. */
	reason?: 'truncated' | 'leak' | 'empty';
}

const normalize = (value: string): string =>
	value
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '');

const ENGLISH = new Set(['the', 'user', 'users', 'is', 'are', 'was', 'asking', 'asked', 'wants', 'wanted', 'should', 'would', 'could', 'respond', 'response', 'reply', 'this', 'that', 'these', 'with', 'which', 'instructions', 'instruction', 'persona', 'need', 'needs', 'let', 'think', 'about', 'according', 'system', 'prompt', 'message', 'because', 'they', 'their', 'answer', 'query', 'question', 'also', 'but', 'and', 'for', 'from', 'have', 'has', 'been', 'will', 'must', 'not', 'what', 'how', 'when', 'then', 'there', 'here', 'tone', 'style', 'sassy', 'character', 'casual', 'context', 'first', 'second', 'maybe', 'okay', 'ok', 'now', 'keep', 'short', 'conversation']);
const SPANISH = new Set(['el', 'la', 'los', 'las', 'que', 'de', 'y', 'en', 'un', 'una', 'es', 'no', 'me', 'te', 'se', 'vos', 'sos', 'con', 'para', 'por', 'mi', 'lo', 'pero', 'como', 'mas', 'che', 'ya', 'si', 'ni', 'al', 'del', 'tu', 'tus', 'sus', 'esto', 'eso', 'ese', 'esa', 'tenes', 'queres', 'puedo', 'hay', 'muy', 'bien', 'mal', 'jaja', 'ajajaj', 'boludo', 'posta']);

/** Frases con las que arranca el razonamiento filtrado, en inglés o en castellano. */
const LEAK_START =
	/^\s*(?:["'“(*_-]*\s*)?(?:the user|this user|user (?:is|was|wants|asked|asks|says|said|seems|message)|they (?:are|want|ask)|i (?:should|need to|must|will|can|'ll|'m going to|have to)|let me|let's|okay[,.! ]|ok[,.! ]|so[,] |first[,] |now[,] |hmm|the (?:message|question|query|request|conversation|context|system|persona|instruction)|my (?:response|reply|answer|persona|instructions)|according to my|as (?:per|an ai)|looking at|based on (?:the|my)|el usuario|este usuario|la persona (?:est[aá]|quiere|pregunta|pide|dice)|quien (?:me )?escribe (?:est[aá]|quiere|pregunta)|debo (?:responder|contestar)|voy a (?:responder|contestar|armar|escribir)|tengo que (?:responder|contestar)|seg[uú]n mis instrucciones|mi (?:respuesta|tarea|objetivo) (?:deber[ií]a|es|ser[aá])|analizando (?:el|la|lo)|pensando en)\b/i;

/** Frases sueltas que delatan que el modelo está hablando de sus propias instrucciones. */
const LEAK_ANYWHERE = /\b(?:system prompt|my instructions|mis instrucciones del sistema|seg[uú]n mi prompt|as an ai|como (?:una )?ia\b|como modelo de lenguaje|<\/?think>|reasoning_content)\b/i;

/**
 * `true` si el texto parece razonamiento interno o está en otro idioma que no es el castellano rioplatense del bot.
 * Es una red de contención: la primera defensa es el formato de `<respuesta>`.
 */
export function looksLikeLeak(text: string): boolean {
	const clean = text.trim();
	if (!clean) return false;
	if (LEAK_START.test(clean) || LEAK_ANYWHERE.test(clean)) return true;

	const words = normalize(clean)
		.replace(/<[^>]*>|https?:\/\/\S+|:[a-z0-9_]+:/g, ' ')
		.split(/[^a-z']+/)
		.filter((word) => word.length > 0);

	if (words.length < 8) return false;

	let english = 0;
	let spanish = 0;
	for (const word of words) {
		if (ENGLISH.has(word)) english++;
		if (SPANISH.has(word)) spanish++;
	}

	// Un mensaje en inglés (o mitad inglés) no es de CapyGG: siempre habla en rioplatense.
	return english >= 4 && english >= spanish * 1.2;
}

const THINK_BLOCK = /<think>[\s\S]*?<\/think>/gi;
const THINK_OPEN = /<think>[\s\S]*$/i;
const MEMORY_BLOCK = /<memoria>([\s\S]*?)<\/memoria>/gi;
const SILENCE = /<silencio\s*\/?>(?:\s*<\/silencio>)?/i;

/**
 * Extrae el mensaje final del texto crudo del modelo. `truncated` indica que el modelo cortó por falta de espacio
 * (en ese caso una respuesta sin cerrar no sirve).
 */
export function parseModelOutput(raw: string, options: { truncated?: boolean } = {}): ParsedOutput {
	let text = raw.replace(THINK_BLOCK, '').replace(THINK_OPEN, '');

	let memory: string | null = null;
	for (const match of text.matchAll(MEMORY_BLOCK)) memory = match[1]!.trim() || memory;
	text = text.replace(MEMORY_BLOCK, '').replace(/<memoria>[\s\S]*$/i, '');

	const closed = [...text.matchAll(/<respuesta>([\s\S]*?)<\/respuesta>/gi)].map((match) => match[1]!.trim()).filter(Boolean);
	let body: string | null = closed.length > 0 ? closed[closed.length - 1]! : null;

	if (body === null) {
		const open = /<respuesta>([\s\S]*)$/i.exec(text);
		if (open) {
			if (options.truncated) return { kind: 'invalid', text: '', memory, reason: 'truncated' };
			body = open[1]!.trim();
		}
	}

	if (body === null && SILENCE.test(text)) return { kind: 'silence', text: '', memory };

	if (body === null) {
		// El modelo ignoró el formato: se aprovecha lo que escribió solo si es una respuesta limpia y completa.
		if (options.truncated) return { kind: 'invalid', text: '', memory, reason: 'truncated' };
		body = text.replace(/<\/?respuesta>/gi, '').trim();
	}

	body = body.replace(/^\s*capygg(?:\s*\(vos\))?\s*:\s*/i, '').trim();

	if (!body) return { kind: 'invalid', text: '', memory, reason: 'empty' };
	if (looksLikeLeak(body)) return { kind: 'invalid', text: '', memory, reason: 'leak' };

	return { kind: 'reply', text: body, memory };
}

/**
 * Parte un texto largo en mensajes de Discord sin cortar frases: primero por párrafos, después por oraciones y, si hace
 * falta, por palabras. Si aun así hay más partes que `maxParts`, el sobrante se descarta cortando en una oración completa.
 */
export function splitForDiscord(text: string, chunkChars: number, maxParts: number): string[] {
	const clean = text.trim();
	if (!clean) return [];
	if (clean.length <= chunkChars) return [clean];

	const units: string[] = [];
	for (const paragraph of clean.split(/\n{2,}/)) {
		if (paragraph.length <= chunkChars) {
			units.push(paragraph);
			continue;
		}
		for (const sentence of paragraph.match(/[^.!?…\n]+[.!?…]*\s*|\n+/g) ?? [paragraph]) {
			if (sentence.length <= chunkChars) units.push(sentence.trim());
			else for (let i = 0; i < sentence.length; i += chunkChars) units.push(sentence.slice(i, i + chunkChars).trim());
		}
	}

	const parts: string[] = [];
	let current = '';
	for (const unit of units.filter(Boolean)) {
		const joined = current ? `${current}\n\n${unit}` : unit;
		if (joined.length <= chunkChars) {
			current = joined;
		} else {
			if (current) parts.push(current);
			current = unit;
		}
	}
	if (current) parts.push(current);

	return parts.slice(0, maxParts);
}
