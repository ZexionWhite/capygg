import type { Scalars } from '@prisma/orm-postgres/components/runtime';
import type { Models } from '../../prisma/contract.js';
import { db } from '../../prisma/db.js';
import type { Region } from '../types/index.js';
import type { RiotSummonerResponse } from '../types/riot.js';
import { RiotApiError, riotClient } from './client.js';
import { createLogger } from '../logger.js';

const logger = createLogger('riot.account-sync');
type RiotAccount = Scalars<Models.public_RiotAccount>;

/**
 * Los PUUID de Riot se cifran por API key: al cambiar de key, los guardados dejan de servir (HTTP 400).
 * Esto vuelve a resolver el PUUID desde el Riot ID guardado y actualiza la base.
 */
export async function refreshStoredPuuid(account: RiotAccount, region: Region): Promise<RiotAccount> {
	const fresh = await riotClient.getAccountByRiotId(account.gameName, account.tagLine, region);
	if (fresh.puuid === account.puuid) return account;

	const taken = await db.orm.public.RiotAccount.first({ puuid: fresh.puuid });
	if (taken) throw new RiotApiError('INVALID_PUUID', 'The refreshed PUUID is already stored for another account.');

	return db.transaction(async (tx) => {
		await tx.orm.public.RankSnapshot.where({ puuid: account.puuid }).updateAll({ puuid: fresh.puuid });
		await tx.orm.public.MatchParticipant.where({ puuid: account.puuid }).updateAll({ puuid: fresh.puuid });
		await tx.orm.public.OtpOverride.where({ puuid: account.puuid }).updateAll({ puuid: fresh.puuid });
		const updated = await tx.orm.public.RiotAccount.where({ puuid: account.puuid }).updateFirst({
			puuid: fresh.puuid,
			gameName: fresh.gameName,
			tagLine: fresh.tagLine
		});
		if (!updated) throw new Error(`Riot account ${account.puuid} was not found while refreshing its PUUID.`);
		return updated;
	});
}

export async function getSummonerRefreshingPuuid(
	account: RiotAccount,
	region: Region
): Promise<{ account: RiotAccount; summoner: RiotSummonerResponse }> {
	try {
		return { account, summoner: await riotClient.getSummonerByPuuid(account.puuid, region) };
	} catch (error) {
		if (!(error instanceof RiotApiError) || error.kind !== 'INVALID_PUUID') throw error;
	}

	const refreshed = await refreshStoredPuuid(account, region);
	logger.info(`PUUID actualizado para ${refreshed.gameName}#${refreshed.tagLine}`);
	return { account: refreshed, summoner: await riotClient.getSummonerByPuuid(refreshed.puuid, region) };
}

const RIOT_ID_SYNC_TTL_MS = 60 * 60 * 1_000;
const lastRiotIdSync = new Map<string, number>();

/** Si la persona cambió su Riot ID, actualiza el nombre guardado. Nunca falla: ante cualquier error devuelve la cuenta tal cual. */
export async function syncRiotId(account: RiotAccount, region: Region): Promise<RiotAccount> {
	const last = lastRiotIdSync.get(account.puuid) ?? 0;
	if (Date.now() - last < RIOT_ID_SYNC_TTL_MS) return account;
	lastRiotIdSync.set(account.puuid, Date.now());

	try {
		const current = await riotClient.getAccountByPuuid(account.puuid, region);
		if (current.gameName === account.gameName && current.tagLine === account.tagLine) return account;

		logger.info(`Riot ID actualizado: ${account.gameName}#${account.tagLine} -> ${current.gameName}#${current.tagLine}`);
		const updated = await db.orm.public.RiotAccount.where({ puuid: account.puuid }).updateFirst({
			gameName: current.gameName,
			tagLine: current.tagLine
		});
		if (!updated) throw new Error(`Riot account ${account.puuid} was not found while syncing its Riot ID.`);
		return updated;
	} catch (error) {
		logger.warn(`No pude sincronizar el Riot ID de ${account.gameName}#${account.tagLine}: ${String(error)}`);
		return account;
	}
}