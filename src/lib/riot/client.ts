import { REGIONS } from '../constants.js';
import type { Region } from '../types/index.js';
import type {
	RiotAccountResponse,
	RiotActiveGame,
	RiotChampionRotation,
	RiotApiErrorKind,
	RiotChampionMastery,
	RiotLeagueEntry,
	RiotMatchDetails,
	RiotMatchSummary,
	RiotMatchTimeline,
	RiotSummonerResponse
} from '../types/riot.js';
import { createLogger } from '../logger.js';
import { riotRateLimiter, riotRequestQueue } from './request-queue.js';
import type { RiotRequestPriority } from './request-queue.js';
import { riotFetch } from './fetch.js';

const REQUEST_TIMEOUT_MS = 8_000;
const logger = createLogger('riot');
/**
 * Account-V1 solo existe en los clusters americas, asia y europe: las cuentas son globales, así que OCE (cuyo cluster de
 * partidas es `sea`) consulta la cuenta por americas.
 */
function accountRoute(region: Region): string {
	const route: string = REGIONS[region].regionalRoute;
	return route === 'sea' ? 'americas' : route;
}

export class RiotApiError extends Error {
	public constructor(
		public readonly kind: RiotApiErrorKind,
		message: string,
		public readonly status?: number
	) {
		super(message);
		this.name = 'RiotApiError';
	}
}

export class RiotClient {
	private readonly apiKey = process.env.RIOT_API_KEY;

	public async getAccountByRiotId(
		gameName: string,
		tagLine: string,
		region: Region,
		priority: RiotRequestPriority = 'normal'
	): Promise<RiotAccountResponse> {
		const route = accountRoute(region);
		const data = await this.request<unknown>(
			`https://${route}.api.riotgames.com/riot/account/v1/accounts/by-riot-id/${encodeURIComponent(gameName)}/${encodeURIComponent(tagLine)}`,
			priority
		);

		if (!this.isAccountResponse(data)) {
			throw new RiotApiError('UNKNOWN', 'Riot returned an invalid account response.');
		}

		return data;
	}

	public async getAccountByPuuid(puuid: string, region: Region, priority: RiotRequestPriority = 'normal'): Promise<RiotAccountResponse> {
		const route = accountRoute(region);
		const data = await this.request<unknown>(
			`https://${route}.api.riotgames.com/riot/account/v1/accounts/by-puuid/${encodeURIComponent(puuid)}`,
			priority
		);

		if (!this.isAccountResponse(data)) {
			throw new RiotApiError('UNKNOWN', 'Riot returned an invalid account response.');
		}

		return data;
	}

	public async getSummonerByPuuid(puuid: string, region: Region, priority: RiotRequestPriority = 'normal'): Promise<RiotSummonerResponse> {
		const platform = REGIONS[region].platform;
		const data = await this.request<unknown>(
			`https://${platform}.api.riotgames.com/lol/summoner/v4/summoners/by-puuid/${encodeURIComponent(puuid)}`,
			priority
		);

		if (!this.isSummonerResponse(data)) {
			throw new RiotApiError('UNKNOWN', 'Riot returned an invalid summoner response.');
		}

		return data;
	}

	public async getLeagueEntriesByPuuid(puuid: string, region: Region, priority: RiotRequestPriority = 'normal'): Promise<RiotLeagueEntry[]> {
		const platform = REGIONS[region].platform;
		const data = await this.request<unknown>(
			`https://${platform}.api.riotgames.com/lol/league/v4/entries/by-puuid/${encodeURIComponent(puuid)}`,
			priority
		);
		if (!this.isLeagueEntriesResponse(data)) throw new RiotApiError('UNKNOWN', 'Riot returned an invalid League response.');
		return data;
	}

	public async getTftLeagueEntriesByPuuid(puuid: string, region: Region, priority: RiotRequestPriority = 'normal'): Promise<RiotLeagueEntry[]> {
		const platform = REGIONS[region].platform;
		const data = await this.request<unknown>(
			`https://${platform}.api.riotgames.com/tft/league/v1/by-puuid/${encodeURIComponent(puuid)}`,
			priority
		);
		if (!this.isLeagueEntriesResponse(data)) throw new RiotApiError('UNKNOWN', 'Riot returned an invalid TFT response.');
		return data;
	}

	/** Partida en vivo de un jugador. Devuelve `null` si no está jugando (Riot responde 404 en ese caso). */
	public async getActiveGameByPuuid(puuid: string, region: Region, priority: RiotRequestPriority = 'normal'): Promise<RiotActiveGame | null> {
		const platform = REGIONS[region].platform;

		try {
			const data = await this.request<unknown>(
				`https://${platform}.api.riotgames.com/lol/spectator/v5/active-games/by-summoner/${encodeURIComponent(puuid)}`,
				priority
			);
			if (!this.isActiveGameResponse(data)) throw new RiotApiError('UNKNOWN', 'Riot returned an invalid active game response.');
			return data;
		} catch (error) {
			if (error instanceof RiotApiError && error.kind === 'NOT_FOUND') return null;
			throw error;
		}
	}

	/** Campeones de la rotación gratuita de la semana. */
	public async getChampionRotation(region: Region, priority: RiotRequestPriority = 'background'): Promise<RiotChampionRotation> {
		const platform = REGIONS[region].platform;
		const data = await this.request<unknown>(`https://${platform}.api.riotgames.com/lol/platform/v3/champion-rotations`, priority);
		const value = data as Partial<RiotChampionRotation> | null;
		if (!value || !Array.isArray(value.freeChampionIds) || !value.freeChampionIds.every((id) => typeof id === 'number')) {
			throw new RiotApiError('UNKNOWN', 'Riot returned an invalid champion rotation response.');
		}
		return value as RiotChampionRotation;
	}

	public async getChampionMasteriesByPuuid(
		puuid: string,
		region: Region,
		priority: RiotRequestPriority = 'normal'
	): Promise<RiotChampionMastery[]> {
		const platform = REGIONS[region].platform;
		const data = await this.request<unknown>(
			`https://${platform}.api.riotgames.com/lol/champion-mastery/v4/champion-masteries/by-puuid/${encodeURIComponent(puuid)}`,
			priority
		);
		if (!this.isChampionMasteriesResponse(data)) throw new RiotApiError('UNKNOWN', 'Riot returned an invalid champion mastery response.');
		return data;
	}

	public async getMatchIdsByPuuid(
		puuid: string,
		region: Region,
		count = 5,
		priority: RiotRequestPriority = 'normal',
		start = 0
	): Promise<string[]> {
		const route = REGIONS[region].regionalRoute;
		const data = await this.request<unknown>(
			`https://${route}.api.riotgames.com/lol/match/v5/matches/by-puuid/${encodeURIComponent(puuid)}/ids?start=${Math.max(0, Math.floor(start))}&count=${Math.min(100, Math.max(0, Math.floor(count)))}`,
			priority
		);
		if (!Array.isArray(data) || !data.every((value): value is string => typeof value === 'string')) {
			throw new RiotApiError('UNKNOWN', 'Riot returned an invalid match list.');
		}
		return data;
	}

	public async getMatchById(matchId: string, puuid: string, region: Region, priority: RiotRequestPriority = 'normal'): Promise<RiotMatchSummary> {
		const route = REGIONS[region].regionalRoute;
		const data = await this.request<unknown>(`https://${route}.api.riotgames.com/lol/match/v5/matches/${encodeURIComponent(matchId)}`, priority);
		if (!this.isMatchResponse(data)) throw new RiotApiError('UNKNOWN', 'Riot returned an invalid match response.');

		const participant = data.info.participants.find((value) => value.puuid === puuid);
		if (!participant) throw new RiotApiError('UNKNOWN', 'Riot match did not contain the requested player.');

		return {
			matchId: data.metadata.matchId,
			queueId: data.info.queueId,
			gameMode: data.info.gameMode,
			gameStartTimestamp: data.info.gameStartTimestamp,
			gameDuration: data.info.gameDuration,
			participant
		};
	}

	/** Fetches the complete Match-V5 payload, including every participant. */
	public async getMatchDetails(matchId: string, region: Region, priority: RiotRequestPriority = 'normal'): Promise<RiotMatchDetails> {
		const route = REGIONS[region].regionalRoute;
		const data = await this.request<unknown>(`https://${route}.api.riotgames.com/lol/match/v5/matches/${encodeURIComponent(matchId)}`, priority);
		if (!this.isMatchResponse(data)) throw new RiotApiError('UNKNOWN', 'Riot returned an invalid match response.');
		const info = data.info as typeof data.info & { gameType?: string; mapId?: number; gameVersion?: string };
		return {
			matchId: data.metadata.matchId,
			queueId: info.queueId,
			gameMode: info.gameMode,
			gameType: info.gameType,
			mapId: info.mapId,
			gameStartTimestamp: info.gameStartTimestamp,
			gameDuration: info.gameDuration,
			gameVersion: info.gameVersion,
			participants: info.participants,
			rawJson: JSON.stringify(data)
		};
	}

	/** Fetches the complete Match-V5 timeline, preserving the original Riot payload. */
	public async getMatchTimeline(matchId: string, region: Region, priority: RiotRequestPriority = 'background'): Promise<RiotMatchTimeline> {
		const route = REGIONS[region].regionalRoute;
		const data = await this.request<unknown>(
			`https://${route}.api.riotgames.com/lol/match/v5/matches/${encodeURIComponent(matchId)}/timeline`,
			priority
		);
		if (!this.isMatchTimelineResponse(data)) throw new RiotApiError('UNKNOWN', 'Riot returned an invalid match timeline.');
		return {
			matchId: data.metadata.matchId,
			participants: data.metadata.participants,
			frames: data.info.frames,
			rawJson: JSON.stringify(data)
		};
	}

	public async getTftMatchIdsByPuuid(puuid: string, region: Region, count = 5, priority: RiotRequestPriority = 'normal'): Promise<string[]> {
		const route = REGIONS[region].regionalRoute;
		const data = await this.request<unknown>(
			`https://${route}.api.riotgames.com/tft/match/v1/matches/by-puuid/${encodeURIComponent(puuid)}/ids?start=0&count=${count}`,
			priority
		);
		if (!Array.isArray(data) || !data.every((value): value is string => typeof value === 'string')) {
			throw new RiotApiError('UNKNOWN', 'Riot returned an invalid TFT match list.');
		}
		return data;
	}

	public async getTftMatchById(
		matchId: string,
		puuid: string,
		region: Region,
		priority: RiotRequestPriority = 'normal'
	): Promise<RiotMatchSummary> {
		const route = REGIONS[region].regionalRoute;
		const data = await this.request<unknown>(`https://${route}.api.riotgames.com/tft/match/v1/matches/${encodeURIComponent(matchId)}`, priority);
		if (!this.isTftMatchResponse(data)) throw new RiotApiError('UNKNOWN', 'Riot returned an invalid TFT match response.');

		const participant = data.info.participants.find((value) => value.puuid === puuid);
		if (!participant) throw new RiotApiError('UNKNOWN', 'TFT match did not contain the requested player.');

		return {
			matchId: data.metadata.matchId,
			queueId: data.info.queueId,
			gameMode: data.info.tftGameType,
			gameStartTimestamp: data.info.gameDatetime,
			gameDuration: data.info.gameLength,
			participant: {
				puuid: participant.puuid,
				championName: '',
				win: participant.placement === 1,
				kills: 0,
				deaths: 0,
				assists: 0,
				placement: participant.placement,
				isTft: true
			}
		};
	}

	private async request<T>(url: string, priority: RiotRequestPriority = 'normal'): Promise<T> {
		if (!this.apiKey) {
			throw new RiotApiError('KEY_INVALID_OR_EXPIRED', 'RIOT_API_KEY is not configured.', 401);
		}

		const endpoint = this.endpointLabel(url);
		const rateLimitRegion = new URL(url).hostname;

		for (let attempt = 0; attempt < 2; attempt++) {
			let response: Response;

			try {
				response = await riotRequestQueue.enqueue(priority, rateLimitRegion, endpoint, async () => {
					const startedAt = Date.now();
					const controller = new AbortController();
					const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

					try {
						const response = await riotFetch(url, {
							signal: controller.signal
						});

						const duration = Date.now() - startedAt;

						await riotRateLimiter.observeResponse(rateLimitRegion, endpoint, response, startedAt);

						const body = await response.arrayBuffer();
						const result = new Response(
							response.status === 204 || response.status === 205 || response.status === 304 ? null : body,
							{ status: response.status, statusText: response.statusText, headers: response.headers }
						);
						logger.debug(`GET ${endpoint} -> HTTP ${result.status} (${duration}ms).`);

						return result;
					} catch (error) {
						const duration = Date.now() - startedAt;

						if (error instanceof DOMException && error.name === 'AbortError') {
							logger.warn(`GET ${endpoint} timed out after ${duration}ms.`);

							throw new RiotApiError('UNAVAILABLE', 'Riot request timed out.');
						}

						logger.warn(`GET ${endpoint} failed after ${duration}ms: ${String(error)}`);

						throw new RiotApiError('UNAVAILABLE', 'Riot could not be reached.');
					} finally {
						clearTimeout(timeout);
					}
				});
			} catch (error) {
				if (error instanceof RiotApiError) throw error;

				logger.warn(`GET ${endpoint} failed: ${String(error)}`);

				throw new RiotApiError('UNAVAILABLE', 'Riot could not be reached.');
			}

			if (response.status === 429) {
				const retryAfter = riotRateLimiter.getRetryAfterMs(response);

				logger.warn(
					`GET ${endpoint} -> HTTP 429 (${retryAfter === null ? 'unknown cooldown' : `${retryAfter}ms cooldown`})${attempt === 0 ? ' · retrying' : ''}.`
				);

				await response.body?.cancel().catch(() => undefined);

				if (attempt === 0) continue;

				throw new RiotApiError(
					'RATE_LIMITED',
					`Riot API rate limit reached${retryAfter === null ? '' : ` (retry after ${Math.ceil(retryAfter / 1_000)}s)`}.`,
					429
				);
			}

			if (response.ok) {
				return (await response.json()) as T;
			}

			if (response.status >= 500 && attempt === 0) {
				await response.body?.cancel().catch(() => undefined);
				await new Promise<void>((resolve) => setTimeout(resolve, 1_000));
				continue;
			}

			const body = await response.text().catch(() => '');
			throw this.errorForStatus(response.status, body);
		}

		throw new RiotApiError('UNAVAILABLE', 'Riot request failed after retry.');
	}

	/** Removes player identifiers from request paths before writing them to logs. */
	private endpointLabel(url: string): string {
		return new URL(url).pathname
			.replace(/\/by-riot-id\/[^/]+\/[^/]+/i, '/by-riot-id/:gameName/:tagLine')
			.replace(/\/by-puuid\/[^/]+/i, '/by-puuid/:puuid')
			.replace(/\/by-summoner\/[^/]+/i, '/by-summoner/:puuid')
			// `by-puuid` (lista de partidas) no es un matchId: sin la exclusión quedaba como /matches/:matchId/:puuid/ids.
			.replace(/\/matches\/(?!by-puuid\/)[^/]+/i, '/matches/:matchId');
	}

	private errorForStatus(status: number, body = ''): RiotApiError {
		if (status === 400 && /decrypt/i.test(body)) {
			return new RiotApiError('INVALID_PUUID', 'Riot could not decrypt the PUUID (it was issued for another API key).', status);
		}
		if (status === 401 || status === 403) return new RiotApiError('KEY_INVALID_OR_EXPIRED', 'Riot API key rejected.', status);
		if (status === 404) return new RiotApiError('NOT_FOUND', 'Riot account was not found.', status);
		if (status === 429) return new RiotApiError('RATE_LIMITED', 'Riot API rate limit reached.', status);
		if (status >= 500) return new RiotApiError('UNAVAILABLE', 'Riot API is unavailable.', status);
		return new RiotApiError('UNKNOWN', `Riot API returned HTTP ${status}.${body ? ` Body: ${body.slice(0, 200)}` : ''}`, status);
	}

	private isAccountResponse(data: unknown): data is RiotAccountResponse {
		if (!data || typeof data !== 'object') return false;
		const value = data as Record<string, unknown>;
		return typeof value.puuid === 'string' && typeof value.gameName === 'string' && typeof value.tagLine === 'string';
	}

	private isSummonerResponse(data: unknown): data is RiotSummonerResponse {
		if (!data || typeof data !== 'object') return false;
		const value = data as Record<string, unknown>;
		return typeof value.puuid === 'string' && typeof value.profileIconId === 'number' && typeof value.summonerLevel === 'number';
	}

	private isLeagueEntriesResponse(data: unknown): data is RiotLeagueEntry[] {
		return (
			Array.isArray(data) &&
			data.every((entry) => {
				if (!entry || typeof entry !== 'object') return false;
				const value = entry as Record<string, unknown>;
				return (
					typeof value.queueType === 'string' &&
					typeof value.tier === 'string' &&
					typeof value.rank === 'string' &&
					typeof value.leaguePoints === 'number' &&
					typeof value.wins === 'number' &&
					typeof value.losses === 'number'
				);
			})
		);
	}

	private isActiveGameResponse(data: unknown): data is RiotActiveGame {
		if (!data || typeof data !== 'object') return false;
		const value = data as Record<string, unknown>;
		return (
			typeof value.gameId === 'number' &&
			typeof value.gameStartTime === 'number' &&
			Array.isArray(value.participants) &&
			value.participants.every((participant) => {
				if (!participant || typeof participant !== 'object') return false;
				const entry = participant as Record<string, unknown>;
				return typeof entry.championId === 'number' && typeof entry.teamId === 'number';
			})
		);
	}

	private isChampionMasteriesResponse(data: unknown): data is RiotChampionMastery[] {
		return (
			Array.isArray(data) &&
			data.every((entry) => {
				if (!entry || typeof entry !== 'object') return false;

				const value = entry as Record<string, unknown>;

				return (
					typeof value.puuid === 'string' &&
					typeof value.championId === 'number' &&
					typeof value.championLevel === 'number' &&
					typeof value.championPoints === 'number' &&
					typeof value.lastPlayTime === 'number' &&
					typeof value.championPointsSinceLastLevel === 'number' &&
					typeof value.championPointsUntilNextLevel === 'number' &&
					typeof value.tokensEarned === 'number' &&
					(value.chestGranted === undefined || value.chestGranted === null || typeof value.chestGranted === 'boolean')
				);
			})
		);
	}

	private isMatchResponse(data: unknown): data is {
		metadata: { matchId: string; participants: string[] };
		info: {
			queueId: number;
			gameMode: string;
			gameStartTimestamp: number;
			gameDuration: number;
			gameType?: string;
			mapId?: number;
			gameVersion?: string;
			participants: RiotMatchSummary['participant'][];
		};
	} {
		if (!data || typeof data !== 'object') return false;
		const value = data as Record<string, unknown>;
		const metadata = value.metadata;
		const info = value.info;
		if (!metadata || typeof metadata !== 'object' || !info || typeof info !== 'object') return false;
		const metadataValue = metadata as Record<string, unknown>;
		const infoValue = info as Record<string, unknown>;
		const participants = infoValue.participants;
		return (
			typeof metadataValue.matchId === 'string' &&
			Array.isArray(metadataValue.participants) &&
			metadataValue.participants.every((puuid): puuid is string => typeof puuid === 'string') &&
			typeof infoValue.queueId === 'number' &&
			typeof infoValue.gameMode === 'string' &&
			typeof infoValue.gameStartTimestamp === 'number' &&
			typeof infoValue.gameDuration === 'number' &&
			Array.isArray(participants) &&
			participants.every((participant) => this.isMatchParticipant(participant))
		);
	}

	private isMatchTimelineResponse(data: unknown): data is {
		metadata: { matchId: string; participants: string[] };
		info: { frames: RiotMatchTimeline['frames'] };
	} {
		if (!data || typeof data !== 'object') return false;
		const value = data as Record<string, unknown>;
		const metadata = value.metadata;
		const info = value.info;
		if (!metadata || typeof metadata !== 'object' || !info || typeof info !== 'object') return false;
		const metadataValue = metadata as Record<string, unknown>;
		const infoValue = info as Record<string, unknown>;
		const frames = infoValue.frames;
		return (
			typeof metadataValue.matchId === 'string' &&
			Array.isArray(metadataValue.participants) &&
			metadataValue.participants.every((puuid): puuid is string => typeof puuid === 'string') &&
			Array.isArray(frames) &&
			frames.every((frame) => {
				if (!frame || typeof frame !== 'object') return false;
				const value = frame as Record<string, unknown>;
				return (
					typeof value.timestamp === 'number' &&
					value.participantFrames !== null &&
					typeof value.participantFrames === 'object' &&
					Array.isArray(value.events) &&
					value.events.every(
						(event) =>
							Boolean(event) &&
							typeof event === 'object' &&
							typeof (event as Record<string, unknown>).type === 'string' &&
							typeof (event as Record<string, unknown>).timestamp === 'number'
					)
				);
			})
		);
	}

	private isMatchParticipant(data: unknown): data is RiotMatchSummary['participant'] {
		if (!data || typeof data !== 'object') return false;
		const value = data as Record<string, unknown>;
		return (
			typeof value.puuid === 'string' &&
			typeof value.championName === 'string' &&
			typeof value.win === 'boolean' &&
			typeof value.kills === 'number' &&
			typeof value.deaths === 'number' &&
			typeof value.assists === 'number'
		);
	}

	private isTftMatchResponse(data: unknown): data is {
		metadata: { matchId: string };
		info: {
			queueId: number;
			tftGameType: string;
			gameDatetime: number;
			gameLength: number;
			participants: Array<{ puuid: string; placement: number }>;
		};
	} {
		if (!data || typeof data !== 'object') return false;
		const value = data as Record<string, unknown>;
		const metadata = value.metadata;
		const info = value.info;
		if (!metadata || typeof metadata !== 'object' || !info || typeof info !== 'object') return false;
		const metadataValue = metadata as Record<string, unknown>;
		const infoValue = info as Record<string, unknown>;
		const participants = infoValue.participants;
		return (
			typeof metadataValue.matchId === 'string' &&
			typeof infoValue.queueId === 'number' &&
			typeof infoValue.tftGameType === 'string' &&
			typeof infoValue.gameDatetime === 'number' &&
			typeof infoValue.gameLength === 'number' &&
			Array.isArray(participants) &&
			participants.every((participant) => {
				if (!participant || typeof participant !== 'object') return false;
				const participantValue = participant as Record<string, unknown>;
				return typeof participantValue.puuid === 'string' && typeof participantValue.placement === 'number';
			})
		);
	}

	/**
	 * Lightweight health check — tries the champion rotation endpoint.
	 * Uses the same method that works in challenges (LAS region).
	 */
	public async healthCheck(): Promise<boolean> {
		if (!this.apiKey) return false;

		try {
			await this.getChampionRotation('LAS', 'background');
			return true;
		} catch {
			return false;
		}
	}
}

export const riotClient = new RiotClient();
