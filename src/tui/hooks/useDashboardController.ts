import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp, useInput } from 'ink';
import { stopBot } from '../../lib/bot.js';
import { getCronJobs, runCronJob, type CronJobSnapshot } from '../../lib/scheduler.js';
import type { LogEntry } from '../../lib/telemetry.js';
import { getCronPresentation } from '../cron-presentation.js';
import { fetchGuildMemberStats, type AccountRow, type GuildRow } from '../data.js';
import { NAV, type LogFilter, type Page } from '../navigation.js';

interface DashboardControllerInput {
	logs: LogEntry[];
	accounts: AccountRow[];
	guilds: GuildRow[];
	crons: CronJobSnapshot[];
	setGuilds: React.Dispatch<React.SetStateAction<GuildRow[]>>;
	setCrons: React.Dispatch<React.SetStateAction<CronJobSnapshot[]>>;
	refresh: (includeLists?: boolean) => Promise<void>;
	setNotice: (message: string) => void;
	maxListRows: number;
}

/**
 * Estado de la interfaz (sección activa, selección, búsqueda, paleta, confirmaciones),
 * las listas filtradas que se muestran y el manejo del teclado.
 */
export function useDashboardController({
	logs,
	accounts,
	guilds,
	crons,
	setGuilds,
	setCrons,
	refresh,
	setNotice,
	maxListRows
}: DashboardControllerInput) {
	const { exit } = useApp();
	const [page, setPage] = useState<Page>('overview');
	const [logFilter, setLogFilter] = useState<LogFilter>('all');
	const [search, setSearch] = useState('');
	const [searchMode, setSearchMode] = useState(false);
	const [paletteOpen, setPaletteOpen] = useState(false);
	const [paletteIndex, setPaletteIndex] = useState(0);
	const [paletteQuery, setPaletteQuery] = useState('');
	const [selectedIndex, setSelectedIndex] = useState(0);
	const [confirm, setConfirm] = useState<'quit' | 'cron' | null>(null);
	const [guildFetchBusy, setGuildFetchBusy] = useState(false);
	const [filterText, setFilterText] = useState('');
	const [shutdownBusy, setShutdownBusy] = useState(false);

	useEffect(() => {
		if (page === 'users' || page === 'accounts' || page === 'guilds' || page === 'database') {
			void refresh(true);
		}
	}, [page, refresh]);

	const filteredLogs = useMemo(
		() =>
			logs.filter((entry) => {
				const levelMatch =
					logFilter === 'all' ||
					entry.level === logFilter ||
					(logFilter === 'error' && entry.level === 'fatal') ||
					(logFilter === 'debug' && entry.level === 'trace');

				const textMatch = !filterText || `${entry.scope} ${entry.message}`.toLowerCase().includes(filterText.toLowerCase());

				return levelMatch && textMatch;
			}),
		[logs, logFilter, filterText]
	);

	const visibleAccounts = useMemo(
		() =>
			accounts.filter((account) =>
				`${account.gameName} ${account.tagLine} ${account.region} ${account.discordId}`.toLowerCase().includes(filterText.toLowerCase())
			),
		[accounts, filterText]
	);

	const visibleGuilds = useMemo(
		() => guilds.filter((guild) => `${guild.name} ${guild.id}`.toLowerCase().includes(filterText.toLowerCase())),
		[guilds, filterText]
	);

	const visibleCrons = useMemo(
		() =>
			crons.filter((job) => {
				const presentation = getCronPresentation(job.name);

				const searchableText = [job.name, job.expression, presentation.title, presentation.description, presentation.category]
					.join(' ')
					.toLowerCase();

				return searchableText.includes(filterText.toLowerCase());
			}),
		[crons, filterText]
	);

	const paletteItems = useMemo(
		() => NAV.filter((item) => `${item.label} ${item.id}`.toLowerCase().includes(paletteQuery.toLowerCase())),
		[paletteQuery]
	);

	const activeListLength =
		page === 'logs'
			? filteredLogs.length
			: page === 'users' || page === 'accounts'
				? visibleAccounts.length
				: page === 'guilds'
					? visibleGuilds.length
					: page === 'crons'
						? visibleCrons.length
						: 0;
	useEffect(() => {
		setSelectedIndex((value) => Math.min(value, Math.max(0, activeListLength - 1)));
	}, [activeListLength]);

	useEffect(() => {
		setSelectedIndex(0);
	}, [filterText, logFilter, page]);

	const navigate = useCallback((nextPage: Page) => {
		setPage(nextPage);
		setSelectedIndex(0);
		setFilterText('');
		setSearch('');
		setSearchMode(false);
		setNotice('');
	}, []);

	const quit = useCallback(async () => {
		if (shutdownBusy) return;

		setShutdownBusy(true);
		setNotice('Shutting down CapyGG…');

		try {
			await stopBot();
		} finally {
			exit();
		}
	}, [exit, shutdownBusy]);

	const executeCron = useCallback(async () => {
		const job = visibleCrons[selectedIndex];

		if (!job) return;

		const started = await runCronJob(job.name);

		setNotice(started ? `Manual execution requested: ${job.name}` : `Could not execute ${job.name} (missing or already running).`);

		setConfirm(null);
		setCrons(getCronJobs());
	}, [visibleCrons, selectedIndex]);

	const fetchGuild = useCallback(async () => {
		const guild = visibleGuilds[selectedIndex];

		if (!guild || guildFetchBusy) return;

		setGuildFetchBusy(true);
		setNotice(`Fetching all members for ${guild.name}…`);

		try {
			const updated = await fetchGuildMemberStats(guild.id);

			if (updated) {
				setGuilds((current) => current.map((item) => (item.id === updated.id ? updated : item)));
			}

			setNotice(updated ? `Member cache refreshed for ${guild.name}.` : 'Guild is no longer available.');
		} catch (error) {
			setNotice(`Member fetch failed: ${error instanceof Error ? error.message : String(error)}`);
		} finally {
			setGuildFetchBusy(false);
		}
	}, [visibleGuilds, selectedIndex, guildFetchBusy]);
	useInput(
		(input, key) => {
			if (key.ctrl && input.toLowerCase() === 'c') {
				setConfirm('quit');
				return;
			}

			if (searchMode) {
				if (key.escape) {
					setSearchMode(false);
					setSearch('');
					return;
				}

				if (key.return) {
					setFilterText(search);
					setSearchMode(false);
					return;
				}

				if (key.backspace || key.delete) {
					setSearch((value) => value.slice(0, -1));
					return;
				}

				if (input && !key.ctrl) setSearch((value) => value + input);

				return;
			}

			if (paletteOpen) {
				if (key.escape) {
					setPaletteOpen(false);
					return;
				}

				if (key.upArrow) {
					setPaletteIndex((value) => Math.max(0, value - 1));
				} else if (key.downArrow) {
					setPaletteIndex((value) => Math.min(Math.max(0, paletteItems.length - 1), value + 1));
				} else if (key.return) {
					const target = paletteItems[paletteIndex];

					if (target) navigate(target.id);

					setPaletteOpen(false);
				} else if (key.backspace || key.delete) {
					setPaletteQuery((value) => value.slice(0, -1));
					setPaletteIndex(0);
				} else if (input && !key.ctrl) {
					setPaletteQuery((value) => value + input);
					setPaletteIndex(0);
				}

				return;
			}

			if (confirm) {
				if (input.toLowerCase() === 'y') {
					if (confirm === 'quit') void quit();
					if (confirm === 'cron') void executeCron();
				} else if (input.toLowerCase() === 'n' || key.escape) {
					setConfirm(null);
				}

				return;
			}

			if (key.ctrl && input.toLowerCase() === 'p') {
				setPaletteOpen(true);
				setPaletteQuery('');
				setPaletteIndex(0);
				return;
			}

			if (key.escape) {
				navigate('overview');
				return;
			}

			if (key.tab) {
				const index = NAV.findIndex((item) => item.id === page);
				navigate(NAV[(index + 1) % NAV.length]!.id);
				return;
			}

			if (key.upArrow) {
				setSelectedIndex((value) =>
					page === 'logs' ? Math.min(Math.max(0, filteredLogs.length - maxListRows), value + 1) : Math.max(0, value - 1)
				);
				return;
			}

			if (key.downArrow) {
				setSelectedIndex((value) => (page === 'logs' ? Math.max(0, value - 1) : Math.min(Math.max(0, activeListLength - 1), value + 1)));
				return;
			}

			if (key.pageUp) {
				setSelectedIndex((value) =>
					page === 'logs' ? Math.min(Math.max(0, filteredLogs.length - maxListRows), value + 10) : Math.max(0, value - 10)
				);
				return;
			}

			if (key.pageDown) {
				setSelectedIndex((value) => (page === 'logs' ? Math.max(0, value - 10) : Math.min(Math.max(0, activeListLength - 1), value + 10)));
				return;
			}

			if (input === 'q') {
				setConfirm('quit');
				return;
			}

			if (input === 'r') {
				void refresh(true);
				return;
			}

			if (input === '/') {
				setSearchMode(true);
				setSearch(filterText);
				return;
			}

			if (input === 'c' && page === 'logs') {
				setLogFilter('all');
				setFilterText('');
				return;
			}

			if (input === 'f' && page === 'logs') {
				const filters: LogFilter[] = ['all', 'info', 'warn', 'error', 'debug'];

				setLogFilter((value) => filters[(filters.indexOf(value) + 1) % filters.length]!);
				return;
			}

			if (input === 'e' && page === 'crons') {
				setConfirm('cron');
				return;
			}

			if (input === 'f' && page === 'guilds') {
				void fetchGuild();
				return;
			}

			if (input === '0') {
				navigate('settings');
				return;
			}

			const number = Number(input);

			if (number >= 1 && number <= 9) {
				navigate(NAV[number - 1]!.id);
				return;
			}
		},
		{ isActive: true }
	);

	return {
		page,
		logFilter,
		search,
		searchMode,
		paletteOpen,
		paletteIndex,
		paletteQuery,
		selectedIndex,
		confirm,
		filterText,
		filteredLogs,
		visibleAccounts,
		visibleGuilds,
		visibleCrons,
		paletteItems
	};
}
