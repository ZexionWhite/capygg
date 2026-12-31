import { createLogger } from '../logger.js';
import { instrumentedFetch } from '../riot/fetch.js';
import { AI } from './config.js';
import { addUsage, dayKey, monthKey, usageCount } from './usage.js';

const log = createLogger('ai');

export interface SearchResult {
	title: string;
	url: string;
	content: string;
	publishedAt: string | null;
}

export type SearchOutcome = { ok: true; results: SearchResult[] } | { ok: false; reason: string };

const cache = new Map<string, { expiresAt: number; outcome: SearchOutcome }>();
const DYNAMIC_QUERY =
	/\b(?:actual(?:idad|mente)?|ahora|hoy|ultimo|ultima|reciente|parche|meta|build|tier\s*list|win\s*rate|winrate|counter|matchup|buff|nerf|cambio|temporada|season|ranked|competitivo|pro\s*play|worlds|mundial|current|latest|today|recent|patch|tier|counterpick|hotfix|update)\b/i;

export function searchConfigured(): boolean {
	return AI.tavilyKey.length > 0;
}

export function isOfficialRiotSource(url: string): boolean {
	try {
		const parsed = new URL(url);
		if (parsed.protocol !== 'https:') return false;
		const host = parsed.hostname.toLowerCase();
		return host === 'riotgames.com' || host.endsWith('.riotgames.com') || host === 'leagueoflegends.com' || host.endsWith('.leagueoflegends.com');
	} catch {
		return false;
	}
}

export function requiresRecentSearch(query: string, requested = false): boolean {
	const normalized = query.normalize('NFD').replace(/[\u0300-\u036f]/g, '');
	return requested || DYNAMIC_QUERY.test(normalized);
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
export async function webSearch(query: string, options: { recent?: boolean; currentPatch?: string | null } = {}): Promise<SearchOutcome> {
	if (!searchConfigured()) return { ok: false, reason: 'La búsqueda en internet no está configurada.' };

	const cleaned = query.replace(/\s+/g, ' ').trim().slice(0, 220);
	if (cleaned.length < 3) return { ok: false, reason: 'La consulta es demasiado corta.' };

	const recent = requiresRecentSearch(cleaned, options.recent);
	const year = new Date().getFullYear();
	const queryWithFreshness = recent
		? `${cleaned} ${options.currentPatch ? `League of Legends patch ${options.currentPatch}` : 'League of Legends'} ${year}`.slice(0, 300)
		: cleaned;
	const cacheKey = `${recent ? 'recent' : 'general'}:${(options.currentPatch ?? '').toLowerCase()}:${queryWithFreshness.toLowerCase()}`;
	const cached = cache.get(cacheKey);
	if (cached && cached.expiresAt > Date.now()) return cached.outcome;
	if (cached) cache.delete(cacheKey);

	let today: number;
	let month: number;
	try {
		[today, month] = await Promise.all([usageCount(dayKey('search')), usageCount(monthKey('search'))]);
	} catch (error) {
		log.error(`No pude verificar la cuota de búsqueda: ${String(error)}`);
		return { ok: false, reason: 'No pude verificar el límite de búsquedas; no hice la consulta.' };
	}
	if (today >= AI.search.dailyCap) return { ok: false, reason: 'Ya se usaron todas las búsquedas de hoy.' };
	if (month >= AI.search.monthlyCap) return { ok: false, reason: 'Ya se usaron todas las búsquedas de este mes.' };

	// Se cuenta antes de pedir: si el pedido falla igual se pudo haber gastado el crédito.
	try {
		await addUsage(dayKey('search'));
		await addUsage(monthKey('search'));
	} catch (error) {
		log.error(`No pude registrar la cuota de búsqueda: ${String(error)}`);
		return { ok: false, reason: 'No pude registrar el uso de búsqueda; no hice la consulta.' };
	}

	try {
		const response = await instrumentedFetch(`${AI.tavilyBaseUrl}/search`, {
			method: 'POST',
			headers: { Authorization: `Bearer ${AI.tavilyKey}`, 'Content-Type': 'application/json' },
			body: JSON.stringify({
				query: queryWithFreshness,
				search_depth: 'basic',
				topic: 'general',
				max_results: AI.search.maxResults,
				include_answer: false,
				include_raw_content: false,
				include_images: false,
				...(recent ? { time_range: 'month' } : {})
			}),
			signal: AbortSignal.timeout(AI.search.timeoutMs)
		});

		if (!response.ok) {
			log.warn(`Tavily respondió HTTP ${response.status}.`);
			return {
				ok: false,
				reason: response.status === 401 || response.status === 403 ? 'La clave de búsqueda fue rechazada.' : 'La búsqueda falló.'
			};
		}

		const data = (await response.json()) as {
			results?: Array<{ title?: unknown; url?: unknown; content?: unknown; published_date?: unknown }>;
		};
		const results = (data.results ?? [])
			.filter((item) => {
				if (typeof item.url !== 'string' || typeof item.content !== 'string') return false;
				try {
					return new URL(item.url).protocol === 'https:';
				} catch {
					return false;
				}
			})
			.slice(0, AI.search.maxResults)
			.map((item): SearchResult => ({
				title: plain(String(item.title ?? ''), 120),
				url: String(item.url),
				content: plain(String(item.content), AI.search.snippetChars),
				publishedAt: typeof item.published_date === 'string' ? plain(item.published_date, 40) : null
			}));

		const outcome: SearchOutcome = { ok: true, results };
		cache.set(cacheKey, { expiresAt: Date.now() + (recent ? 10 : 360) * 60_000, outcome });
		if (cache.size > 100) {
			const oldestKey = cache.keys().next().value;
			if (oldestKey) cache.delete(oldestKey);
		}
		return outcome;
	} catch (error) {
		log.warn(`No pude buscar en internet: ${String(error)}`);
		return { ok: false, reason: 'La búsqueda no respondió.' };
	}
}
