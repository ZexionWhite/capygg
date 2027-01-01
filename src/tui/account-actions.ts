import { container } from '@sapphire/framework';
import { refreshPlayerAutomation } from '../lib/player/automation.js';
import { describeUnlinkFailures, unlinkAccount } from '../lib/player/unlink.js';
import { syncAccountMastery, syncAccountMatches } from '../lib/riot/data-sync.js';
import { isRegion } from '../lib/types/index.js';

export type AccountAction = 'unlink' | 'forceSync' | 'forceRoles' | 'forceMastery' | 'deleteData';

function rolesSummary(changes: Awaited<ReturnType<typeof refreshPlayerAutomation>>): string {
	const parts = [
		`${changes.elo} elo`,
		`${changes.region} region`,
		`${changes.lane} lane`,
		`${changes.otp} OTP`,
		`${changes.distinctions} distinctions`
	];
	return `${parts.join(' · ')} role changes${changes.eloFailed ? ' · rank lookup failed' : ''}`;
}

/**
 * Ejecuta una acción de la pantalla de cuentas de la TUI. Corre dentro del mismo proceso que el bot,
 * así que usa directamente las funciones del bot. Devuelve el texto para mostrar o tira un Error.
 */
export async function runAccountAction(puuid: string, action: AccountAction): Promise<string> {
	const account = await container.prisma.orm.public.RiotAccount.first({ puuid });
	if (!account) throw new Error('Account not found (it may have been unlinked already).');

	const label = `${account.gameName}#${account.tagLine}`;

	switch (action) {
		case 'unlink': {
			const result = await unlinkAccount(account);
			const failed = describeUnlinkFailures(result.failures);
			return `Unlinked ${label} · ${result.rolesRemoved} roles removed in ${result.guilds} server(s)${failed ? ` · could not clean everything in: ${failed}` : ''}`;
		}

		case 'forceSync': {
			if (!isRegion(account.region)) throw new Error(`Invalid region "${account.region}".`);
			const sync = await syncAccountMatches(account, account.region, 'normal');
			const changes = await refreshPlayerAutomation(puuid, { priority: 'normal' });
			return `Match sync for ${label}: ${sync.stored} new, ${sync.errors} errors · ${rolesSummary(changes)}`;
		}

		case 'forceRoles': {
			const changes = await refreshPlayerAutomation(puuid, { priority: 'normal' });
			return `Roles refreshed for ${label}: ${rolesSummary(changes)}`;
		}

		case 'forceMastery': {
			await syncAccountMastery(account, 'normal');
			const changes = await refreshPlayerAutomation(puuid, { priority: 'normal' });
			return `Mastery synced for ${label} · ${rolesSummary(changes)}`;
		}

		case 'deleteData': {
			// Borra lo sincronizado de Riot (maestría, partidas, rangos) y reinicia el estado de sync para que se vuelva a traer.
			// La cuenta sigue vinculada. Los roles de posición, OTP y distinciones se recalculan en la próxima automatización.
			await container.prisma.transaction(async (tx) => {
				await tx.orm.public.ChampionMastery.where({ puuid }).deleteAll();
				await tx.orm.public.MatchParticipant.where({ puuid }).deleteAll();
				await tx.orm.public.RankSnapshot.where({ puuid }).deleteAll();
				const updated = await tx.orm.public.RiotAccount.where({ puuid }).updateFirst({
					masterySyncedAt: null,
					rankSyncedAt: null,
					matchesSyncedAt: null,
					matchHistoryBackfilledAt: null,
					matchHistoryBackfillOffset: 0,
					matchHistoryBackfillComplete: false
				});
				if (!updated) throw new Error('Account not found (it may have been unlinked already).');
				await tx.orm.public.MatchRecord.where((match) => match.participants.none()).deleteAll();
			});
			return `Synced data deleted for ${label}; it will be fetched again by the next syncs.`;
		}
	}
}
