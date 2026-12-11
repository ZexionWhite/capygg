import { telemetry } from '../telemetry.js';
import type { ApiProvider } from '../telemetry.js';

/**
 * Provider detection for telemetry.
 * Keep in sync with the list in telemetry.ts.
 */
function providerFromUrl(url: string): ApiProvider | 'discord' | 'other' {
	try {
		const hostname = new URL(url).hostname;
		if (hostname.endsWith('api.riotgames.com')) return 'riot';
		if (hostname.endsWith('ddragon.leagueoflegends.com')) return 'ddragon';
		if (hostname.endsWith('communitydragon.org')) return 'communitydragon';
		if (hostname.endsWith('discord.com') || hostname.endsWith('discord.gg')) return 'discord';
	} catch {
		// ignore malformed URLs
	}
	return 'other';
}

/**
 * Thin wrapper around native fetch that records telemetry for known providers.
 * Does NOT monkeypatch globalThis.fetch — call this explicitly where you want instrumentation.
 */
export async function instrumentedFetch(url: string, init?: RequestInit): Promise<Response> {
	const startedAt = Date.now();
	const provider = providerFromUrl(url);

	try {
		const response = await fetch(url, init);
		const status = response.status;
		if (provider !== 'other') {
			telemetry.recordApiRequest(provider, Date.now() - startedAt, status, new URL(url).pathname);
		}
		return response;
	} catch (error) {
		if (provider !== 'other') {
			telemetry.recordApiRequest(provider, Date.now() - startedAt, 599, new URL(url).pathname);
		}
		throw error;
	}
}

/**
 * Wrapper for Riot API calls — always records as 'riot' provider.
 * Adds the API key header automatically.
 */
export async function riotFetch(url: string, init?: RequestInit): Promise<Response> {
	const apiKey = process.env.RIOT_API_KEY;
	const headers = new Headers(init?.headers);
	if (apiKey && !headers.has('X-Riot-Token')) {
		headers.set('X-Riot-Token', apiKey);
	}
	return instrumentedFetch(url, { ...init, headers });
}

/**
 * Convenience wrapper for Discord REST calls — always records as 'discord' provider.
 */
export async function discordFetch(url: string, init?: RequestInit): Promise<Response> {
	const startedAt = Date.now();
	try {
		const response = await fetch(url, init);
		telemetry.recordApiRequest('discord', Date.now() - startedAt, response.status, new URL(url).pathname);
		return response;
	} catch (error) {
		telemetry.recordApiRequest('discord', Date.now() - startedAt, 599, new URL(url).pathname);
		throw error;
	}
}