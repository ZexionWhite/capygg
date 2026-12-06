import { useCallback, useEffect, useMemo, useState } from 'react';
import { useApp, useInput } from 'ink';
import { stopBot } from '../../lib/bot.js';
import { getCronJobs, runCronJob, type CronJobSnapshot } from '../../lib/scheduler.js';
import type { LogEvent } from '../../lib/logging/events.js';
import { getCronPresentation } from '../cron-presentation.js';
import { fetchGuildMemberStats, type AccountRow, type GuildRow } from '../data.js';
import { NAV, type Page } from '../navigation.js';
import type { LogFilter } from '../../lib/logging/events.js';
import { logStore } from '../../lib/logging/store.js';
import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { tmpdir } from 'node:os';

interface DashboardControllerInput {
	logs: LogEvent[];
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
	const [logTypeFilter, setLogTypeFilter] = useState<LogEvent['type'] | 'all'>('all');
	const [logGuildFilter, setLogGuildFilter] = useState<string | 'all'>('all');
	const [logUserFilter, setLogUserFilter] = useState<string | 'all'>('all');
	const [logTimeFilter, setLogTimeFilter] = useState<'all' | '1h' | '6h' | '24h'>('all');
	const [expandedLogIndex, setExpandedLogIndex] = useState<number | null>(null);
	const [search, setSearch] = useState('');
	const [searchMode, setSearchMode] = useState(false);
	const [paletteOpen, setPaletteOpen] = useState(false);
	const [paletteIndex, setPaletteIndex] = useState(0);
	const [paletteQuery, setPaletteQuery] = useState('');
	const [selectedIndex, setSelectedIndex] = useState(0);
	const [confirm, setConfirm] = useState<'quit' | 'cron' | 'accountAction' | null>(null);
	const [guildFetchBusy, setGuildFetchBusy] = useState(false);
	const [filterText, setFilterText] = useState('');
	const [shutdownBusy, setShutdownBusy] = useState(false);
	const [accountDetail, setAccountDetail] = useState<AccountRow | null>(null);
	// Accounts y Users comparten el mismo detalle expandido, así que Enter/Esc/acciones valen para ambas.
	const isAccountPage = page === 'accounts' || page === 'users';
	const [accountAction, setAccountAction] = useState<'unlink' | 'forceSync' | 'forceRoles' | 'forceMastery' | 'deleteData' | null>(null);

	useEffect(() => {
		if (page === 'users' || page === 'accounts' || page === 'guilds' || page === 'database') {
			void refresh(true);
		}
	}, [page, refresh]);

	const filteredLogs = useMemo(() => {
		const now = Date.now();
		const timeFilters: Record<'all' | '1h' | '6h' | '24h', number> = {
			all: 0,
			'1h': now - 60 * 60 * 1000,
			'6h': now - 6 * 60 * 60 * 1000,
			'24h': now - 24 * 60 * 60 * 1000,
		};

		const since = timeFilters[logTimeFilter];

		return logStore.query({
			types: logTypeFilter === 'all' ? undefined : [logTypeFilter],
			guildId: logGuildFilter === 'all' ? undefined : logGuildFilter,
			userId: logUserFilter === 'all' ? undefined : logUserFilter,
			since,
			limit: 2000,
		});
	}, [logs, logTypeFilter, logGuildFilter, logUserFilter, logTimeFilter]);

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
	}, [filterText, logFilter, logTypeFilter, logGuildFilter, logUserFilter, logTimeFilter, page]);

	const navigate = useCallback((nextPage: Page) => {
		setPage(nextPage);
		setAccountDetail(null);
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

	const executeAccountAction = useCallback(async (puuid: string, action: 'unlink' | 'forceSync' | 'forceRoles' | 'forceMastery' | 'deleteData') => {
		setNotice(`Executing ${action} for ${puuid.slice(0, 8)}…`);
		try {
			if (action === 'unlink') {
				await fetch(`/api/tui/accounts/${puuid}/unlink`, { method: 'POST' });
				setNotice('Account unlinked successfully');
			} else if (action === 'forceSync') {
				await fetch(`/api/tui/accounts/${puuid}/sync`, { method: 'POST' });
				setNotice('Force sync requested');
			} else if (action === 'forceRoles') {
				await fetch(`/api/tui/accounts/${puuid}/roles`, { method: 'POST' });
				setNotice('Force roles sync requested');
			} else if (action === 'forceMastery') {
				await fetch(`/api/tui/accounts/${puuid}/mastery`, { method: 'POST' });
				setNotice('Force mastery sync requested');
			} else if (action === 'deleteData') {
				await fetch(`/api/tui/accounts/${puuid}/data`, { method: 'DELETE' });
				setNotice('Account data deleted');
			}
			void refresh(true);
			setAccountDetail(null);
		} catch (error) {
			setNotice(`Action failed: ${error instanceof Error ? error.message : String(error)}`);
		}
	}, [refresh]);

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
		async (input, key) => {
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
					if (confirm === 'accountAction' && accountDetail && accountAction) {
						void executeAccountAction(accountDetail.puuid, accountAction);
						setConfirm(null);
						setAccountAction(null);
					}
				} else if (input.toLowerCase() === 'n' || key.escape) {
					setConfirm(null);
					setAccountAction(null);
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
				if (accountDetail && isAccountPage) {
					setAccountDetail(null);
					return;
				}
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

			if (input === 't' && page === 'logs') {
				const types: (LogEvent['type'] | 'all')[] = ['all', 'COMMAND', 'ROLE_CHANGE', 'ELO_SYNC', 'API_BATCH', 'CRON_TICK', 'VERIFICATION', 'LFG_ACTION', 'ERROR'];
				setLogTypeFilter((value) => types[(types.indexOf(value) + 1) % types.length]!);
				return;
			}

			if (input === 'g' && page === 'logs') {
				const stats = logStore.getStats();
				const guilds = ['all', ...Object.keys(stats.byGuild).sort()];
				setLogGuildFilter((value) => guilds[(guilds.indexOf(value) + 1) % guilds.length]!);
				return;
			}

			if (input === 'u' && page === 'logs') {
				// Toggle user filter between all and selected user
				const stats = logStore.getStats();
				const users = ['all', ...Object.keys(stats.byUser).sort()];
				setLogUserFilter((value) => users[(users.indexOf(value) + 1) % users.length]!);
				return;
			}

			if (input === 'y' && page === 'logs') {
				const timeFilters: ('all' | '1h' | '6h' | '24h')[] = ['all', '1h', '6h', '24h'];
				setLogTimeFilter((value) => timeFilters[(timeFilters.indexOf(value) + 1) % timeFilters.length]!);
				return;
			}

			if (input === ' ' && page === 'logs') {
				// Toggle expanded log
				setExpandedLogIndex((current) => (current === selectedIndex ? null : selectedIndex));
				return;
			}

			if ((input === 'x' || input === 'X') && page === 'logs') {
				// Copy last 200 logs to temp file
				const json = logStore.exportJson(200);
				const path = join(tmpdir(), 'capygg-logs.json');
				await writeFile(path, json).then(() => setNotice(`Saved last 200 logs to ${path}`)).catch(() => setNotice('Failed to write file'));
				return;
			}

			if ((input === 'X' || input === 'e') && page === 'logs' && key.shift) {
				// Export all filtered logs as JSONL
				const jsonl = logStore.exportJsonl({ types: logTypeFilter === 'all' ? undefined : [logTypeFilter], guildId: logGuildFilter === 'all' ? undefined : logGuildFilter, userId: logUserFilter === 'all' ? undefined : logUserFilter });
				const path = join(tmpdir(), 'capygg-logs.jsonl');
				await writeFile(path, jsonl).then(() => setNotice(`Exported ${jsonl.split('\n').length} logs to ${path}`)).catch(() => setNotice('Failed to write file'));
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

			// Account detail view
			if (accountDetail && isAccountPage) {
				if (input === 'u') { // Unlink
					setAccountAction('unlink');
					setConfirm('accountAction');
					return;
				}
				if (input === 's') { // Force sync
					setAccountAction('forceSync');
					setConfirm('accountAction');
					return;
				}
				if (input === 'o') { // Force roles sync
					setAccountAction('forceRoles');
					setConfirm('accountAction');
					return;
				}
				if (input === 'm') { // Force mastery sync
					setAccountAction('forceMastery');
					setConfirm('accountAction');
					return;
				}
				if (input === 'd') { // Delete data
					setAccountAction('deleteData');
					setConfirm('accountAction');
					return;
				}
				if (key.escape) {
					setAccountDetail(null);
					return;
				}
				return;
			}

			// Open account detail
			if (!accountDetail && isAccountPage && input === '\r') {
				const list = page === 'accounts' ? visibleAccounts : visibleAccounts;
				const account = list[selectedIndex];
				if (account) setAccountDetail(account);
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
		logTypeFilter,
		logGuildFilter,
		logUserFilter,
		logTimeFilter,
		expandedLogIndex,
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
		paletteItems,
		accountDetail,
		accountAction
	};
}
