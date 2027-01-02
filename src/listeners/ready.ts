import { ApplyOptions } from '@sapphire/decorators';
import { Listener } from '@sapphire/framework';
import type { StoreRegistryValue } from '@sapphire/pieces';
import { blue, gray, green, magenta, magentaBright, white, yellow } from 'colorette';
import { startVerificationWorker } from '../lib/verification/worker.js';
import { migrateLegacyRoleKeys } from '../lib/roles.js';
import { createLogger } from '../lib/logger.js';
import { startChampionCatalogWorker } from '../lib/riot/champion-catalog.js';
import { refreshAllChallenges } from '../lib/challenges/service.js';
import { expireLfgPosts } from '../lib/lfg/service.js';
import { startPlayerAutomationWorker } from '../lib/player/automation-queue.js';
import { registerManagedCronJob, scheduleCronJob } from '../lib/scheduler.js';
import { enqueueRiotDataJob, RIOT_DATA_SCHEDULES } from '../lib/riot/data-sync-queue.js';

const logger = createLogger('ready');

const dev = process.env.NODE_ENV !== 'production';

@ApplyOptions<Listener.Options>({ once: true })
export class UserEvent extends Listener {
	private readonly style = dev ? yellow : blue;

	public override run() {
		if (process.env.CAPYGG_TUI !== '1') this.printBanner();
		this.printStoreDebugInformation();
		void migrateLegacyRoleKeys().catch((error) => logger.error('Failed to migrate legacy role keys.', error));
		startVerificationWorker();
		startChampionCatalogWorker();
		void startPlayerAutomationWorker().catch((error: unknown) => {
			logger.error('Failed to start Discord player automation worker.', error);
		});
		for (const job of RIOT_DATA_SCHEDULES) {
			registerManagedCronJob(job.name, job.pattern, () => enqueueRiotDataJob(job.name));
		}
		// Cierra las búsquedas de /lfg y /duo que vencieron.
		scheduleCronJob('lfg-expiry', '0 * * * * *', expireLfgPosts, { skipCronSlot: true });
		// Actualiza los challenges y el ranking unos minutos después de cada sincronización de partidas.
		scheduleCronJob('challenges-refresh', '0 3-59/10 * * * *', refreshAllChallenges);
	}

	private printBanner() {
		const success = green('+');

		const llc = dev ? magentaBright : white;
		const blc = dev ? magenta : blue;

		const line01 = llc('');
		const line02 = llc('');
		const line03 = llc('');

		// Offset Pad
		const pad = ' '.repeat(7);

		console.log(
			String.raw`
${line01} ${pad}${blc('1.0.0')}
${line02} ${pad}[${success}] Gateway
${line03}${dev ? ` ${pad}${blc('<')}${llc('/')}${blc('>')} ${llc('DEVELOPMENT MODE')}` : ''}
		`.trim()
		);
	}

	private printStoreDebugInformation() {
		const { client, logger } = this.container;
		const stores = [...client.stores.values()];
		const last = stores.pop()!;

		for (const store of stores) logger.info(this.styleStore(store, false));
		logger.info(this.styleStore(last, true));
	}

	private styleStore(store: StoreRegistryValue, last: boolean) {
		return gray(`${last ? '└─' : '├─'} Loaded ${this.style(store.size.toString().padEnd(3, ' '))} ${store.name}.`);
	}
}
