import { useCallback, useEffect, useState } from 'react';
import { startBot } from '../../lib/bot.js';
import { getCronJobs, type CronJobSnapshot } from '../../lib/scheduler.js';
import { telemetry, type LogEntry } from '../../lib/telemetry.js';
import { logStore } from '../../lib/logging/store.js';
import { startRemoteLogSubscription } from '../../lib/logging/remote.js';
import type { LogEvent } from '../../lib/logging/events.js';
import {
	getMetricsSnapshot,
	loadInfrastructureStatus,
	loadAccounts,
	loadDatabaseStats,
	loadGuilds,
	loadOverview,
	type AccountRow,
	type GuildRow,
	type InfrastructureStatus,
	type OverviewData
} from '../data.js';

/**
 * Estado vivo del panel: arranque del bot, refresco periódico, logs y métricas.
 * Todas las suscripciones y timers se limpian al desmontar.
 */
export function useDashboardData(setNotice: (message: string) => void) {
	const [botReady, setBotReady] = useState(false);
	const [botError, setBotError] = useState<string | null>(null);
	const [logs, setLogs] = useState<LogEvent[]>(logStore.getAll());
	const [legacyLogs, setLegacyLogs] = useState<LogEntry[]>(telemetry.getLogs());
	const [overview, setOverview] = useState<OverviewData | null>(null);
	const [accounts, setAccounts] = useState<AccountRow[]>([]);
	const [guilds, setGuilds] = useState<GuildRow[]>([]);
	const [crons, setCrons] = useState<CronJobSnapshot[]>([]);
	const [database, setDatabase] = useState<Record<string, number>>({});
	const [metrics, setMetrics] = useState(() => getMetricsSnapshot());
	const [infrastructure, setInfrastructure] = useState<InfrastructureStatus>({
		database: { state: 'checking', latencyMs: null },
		redis: { state: 'checking', latencyMs: null },
		checkedAt: Date.now()
	});

	const refresh = useCallback(
		async (includeLists = false) => {
			try {
				const [nextOverview, nextCrons] = await Promise.all([loadOverview(), Promise.resolve(getCronJobs())]);

				setOverview((current) => (JSON.stringify(current) === JSON.stringify(nextOverview) ? current : nextOverview));

				setCrons((current) => (JSON.stringify(current) === JSON.stringify(nextCrons) ? current : nextCrons));

				if (includeLists) {
					const [nextAccounts, nextGuilds, nextDatabase] = await Promise.all([loadAccounts(), loadGuilds(), loadDatabaseStats()]);

					setAccounts((current) => (JSON.stringify(current) === JSON.stringify(nextAccounts) ? current : nextAccounts));

					setGuilds((current) => (JSON.stringify(current) === JSON.stringify(nextGuilds) ? current : nextGuilds));

					setDatabase((current) => (JSON.stringify(current) === JSON.stringify(nextDatabase) ? current : nextDatabase));
				}
			} catch (error) {
				setNotice(`Refresh failed: ${error instanceof Error ? error.message : String(error)}`);
			}
		},
		[setNotice]
	);

	useEffect(() => {
		let mounted = true;
		let stopRemoteLogs: (() => Promise<void>) | undefined;
		let checkingInfrastructure = false;

		const refreshInfrastructure = async () => {
			if (checkingInfrastructure) return;
			checkingInfrastructure = true;
			try {
				const next = await loadInfrastructureStatus();
				if (mounted) setInfrastructure(next);
			} finally {
				checkingInfrastructure = false;
			}
		};

		const onEvent = () => {
			if (!mounted) return;
			const nextLogs = logStore.getAll();
			setLogs((current) =>
				current.length === nextLogs.length && current[current.length - 1]?.timestamp === nextLogs[nextLogs.length - 1]?.timestamp
					? current
					: nextLogs
			);
			setLegacyLogs(telemetry.getLogs());
		};

		logStore.on('event', onEvent);
		void refreshInfrastructure();
		void startRemoteLogSubscription().then((stop) => {
			if (mounted) stopRemoteLogs = stop;
			else void stop().catch((error: unknown) => setNotice(`Could not stop worker log subscription: ${String(error)}`));
		}).catch((error: unknown) => {
			if (mounted) setNotice(`Could not subscribe to worker logs: ${error instanceof Error ? error.message : String(error)}`);
		});

		void startBot({ silentLogs: true })
			.then(() => {
				if (mounted) {
					setBotReady(true);
					setNotice('Gateway connected. Control panel ready.');
					void refresh(true);
				}
			})
			.catch((error) => {
				if (mounted) {
					setBotError(error instanceof Error ? error.message : String(error));
				}
			});

		const interval = setInterval(() => {
			if (!mounted) return;
			void refresh(false);
		}, 5_000);
		const infrastructureInterval = setInterval(() => {
			if (mounted) void refreshInfrastructure();
		}, 5_000);

		return () => {
			mounted = false;
			clearInterval(interval);
			clearInterval(infrastructureInterval);
			logStore.off('event', onEvent);
			if (stopRemoteLogs) {
				void stopRemoteLogs().catch((error: unknown) => setNotice(`Could not stop worker log subscription: ${String(error)}`));
			}
		};
	}, [refresh, setNotice]);

	useEffect(() => {
		const updateMetrics = () => setMetrics(getMetricsSnapshot());

		telemetry.on('metrics', updateMetrics);

		return () => {
			telemetry.off('metrics', updateMetrics);
		};
	}, []);

	return { botReady, botError, logs, legacyLogs, overview, accounts, guilds, setGuilds, crons, setCrons, database, infrastructure, metrics, refresh };
}
