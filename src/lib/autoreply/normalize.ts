/** Minúsculas, sin tildes ni símbolos: "¡Perdí en el LoL!" -> "perdi en el lol". */
export function normalize(text: string): string {
	return text
		.toLowerCase()
		.normalize('NFD')
		.replace(/[\u0300-\u036f]/g, '')
		.replace(/[^a-z0-9?+#/\s]/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
}

/** Algo que sabe decir si un texto normalizado "calza". */
export interface Matcher {
	test(text: string): boolean;
}

function escapeRegExp(value: string): string {
	return value.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&');
}

/** Cualquiera de estas palabras o frases completas (escritas ya normalizadas). */
export function words(...terms: string[]): RegExp {
	return new RegExp(`(?<![a-z0-9])(?:${terms.map(escapeRegExp).join('|')})(?![a-z0-9])`);
}

/** Tienen que calzar todos. */
export function all(...matchers: Matcher[]): Matcher {
	return { test: (text) => matchers.every((matcher) => matcher.test(text)) };
}

/** Alcanza con que calce uno. */
export function any(...matchers: Matcher[]): Matcher {
	return { test: (text) => matchers.some((matcher) => matcher.test(text)) };
}
