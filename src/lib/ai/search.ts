import { createLogger } from '../logger.js';
import { instrumentedFetch } from '../riot/fetch.js';
import { AI } from './config.js';
import { addUsage, dayKey, monthKey, usageCount } from './usage.js';

const log = createLogger('ai');

export interface SearchResult {
	title: string;
	url: string;
	content: string;
}

export type SearchOutcome = { ok: true; results: SearchResult[] } | { ok: false; reason: string };

export function searchConfigured(): boolean {
	return AI.tavilyKey.length > 0;
}

function plain(text: string, max: number): string {
	const clean = text
		.replace(/<[^>]*>/g, ' ')
		.replace(/\s+/g, ' ')
		.trim();
	return clean.length > max ? `${clean.slice(0, max - 1).trimEnd()}…` : clean;
}

/**
 * Busca en internet con Tavily (plan gratis: 1.000 créditos por mes, una búsqueda básica cuesta uno).
 * Tiene tope diario y mensual propios: si se llega, devuelve un motivo en vez de gastar de más.
 * Devuelve solo fragmentos cortos; nunca se abre una página.
 */
export async function webSearch(query: string, options: { recent?: boolean } = {}): Promise<SearchOutcome> {
	if (!searchConfigured()) return { ok: false, reason: 'La búsqueda en internet no está configurada.' };

	const cleaned = query.replace(/\s+/g, ' ').trim().slice(0, 220);
	if (cleaned.length < 3) return { ok: false, reason: 'La consulta es demasiado corta.' };

	const [today, month] = await Promise.all([usageCount(dayKey('search')), usageCount(monthKey('search'))]);
	if (today >= AI.search.dailyCap) return { ok: false, reason: 'Ya se usaron todas las búsquedas de hoy.' };
	if (month >= AI.search.monthlyCap) return { ok: false, reason: 'Ya se usaron todas las búsquedas de este mes.' };

	// Se cuenta antes de pedir: si el pedido falla igual se pudo haber gastado el crédito.
	await Promise.all([addUsage(dayKey('search')), addUsage(monthKey('search'))]).catch(() => null);

	try {
		const response = await instrumentedFetch(`${AI.tavilyBaseUrl}/search`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${AI.tavilyKey}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({
				query: cleaned,
				search_depth: 'basic',
				topic: 'general',
				max_results: AI.search.maxResults,
				include_answer: false,
				include_raw_content: false,
				include_images: false,
				...(options.recent ? { time_range: 'month' } : {})
			}),
			signal: AbortSignal.timeout(AI.search.timeoutMs)
		});

		if (!response.ok) {
			log.warn(`Tavily respondió HTTP ${response.status}.`);
			return { ok: false, reason: response.status === 401 || response.status === 403 ? 'La clave de búsqueda fue rechazada.' : 'La búsqueda falló.' };
		}

		const data = (await response.json()) as { results?: Array<{ title?: unknown; url?: unknown; content?: unknown }> };
		const results = (data.results ?? [])
			.filter((item) => typeof item.url === 'string' && /^https?:\/\//.test(item.url) && typeof item.content === 'string')
			.slice(0, AI.search.maxResults)
			.map((item): SearchResult => ({ title: plain(String(item.title ?? ''), 120), url: String(item.url), content: plain(String(item.content), AI.search.snippetChars) }));

		return { ok: true, results };
	} catch (error) {
		log.warn(`No pude buscar en internet: ${String(error)}`);
		return { ok: false, reason: 'La búsqueda no respondió.' };
	}
}
