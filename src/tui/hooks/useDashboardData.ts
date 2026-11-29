import { useCallback, useEffect, useState } from 'react';
import { startBot } from '../../lib/bot.js';
import { getCronJobs, type CronJobSnapshot } from '../../lib/scheduler.js';
import { telemetry, type LogEntry } from '../../lib/telemetry.js';
import {
	getMetricsSnapshot,
	loadAccounts,
	loadDatabaseStats,
	loadGuilds,
	loadOverview,
	type AccountRow,
	type GuildRow,
	type OverviewData
} from '../data.js';

/**
 * Estado vivo del panel: arranque del bot, refresco periódico, logs y métricas.
 * Todas las suscripciones y timers se limpian al desmontar.
 */
export function useDashboardData(setNotice: (message: string) => void) {
	const [botReady, setBotReady] = useState(false);
	const [botError, setBotError] = useState<string | null>(null);
	const [logs, setLogs] = useState<LogEntry[]>(telemetry.getLogs());
	const [overview, setOverview] = useState<OverviewData | null>(null);
	const [accounts, setAccounts] = useState<AccountRow[]>([]);
	const [guilds, setGuilds] = useState<GuildRow[]>([]);
	const [crons, setCrons] = useState<CronJobSnapshot[]>([]);
	const [database, setDatabase] = useState<Record<string, number>>({});
	const [metrics, setMetrics] = useState(() => getMetricsSnapshot());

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
		let logRefreshTimer: NodeJS.Timeout | undefined;

		const onLog = () => {
			if (!mounted) return;

			if (logRefreshTimer) clearTimeout(logRefreshTimer);

			logRefreshTimer = setTimeout(() => {
				if (!mounted) return;

				const nextLogs = telemetry.getLogs();

				setLogs((current) =>
					current.length === nextLogs.length && current[current.length - 1]?.id === nextLogs[nextLogs.length - 1]?.id ? current : nextLogs
				);
			}, 120);
		};

		telemetry.on('log', onLog);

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

		return () => {
			mounted = false;
			clearInterval(interval);

			if (logRefreshTimer) clearTimeout(logRefreshTimer);

			telemetry.off('log', onLog);
		};
	}, [refresh]);

	useEffect(() => {
		const updateMetrics = () => setMetrics(getMetricsSnapshot());

		telemetry.on('metrics', updateMetrics);

		return () => {
			telemetry.off('metrics', updateMetrics);
		};
	}, []);

	return { botReady, botError, logs, overview, accounts, guilds, setGuilds, crons, setCrons, database, metrics, refresh };
}
