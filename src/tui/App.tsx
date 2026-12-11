import { useMemo, useState } from 'react';
import { Box, Text } from 'ink';
import { getBotClient } from '../lib/bot.js';
import { riotRequestQueue } from '../lib/riot/request-queue.js';
import { ActivityLine } from './components/ActivityLine.js';
import { PersistentHeader } from './components/Header.js';
import { CommandPalette, ConfirmPrompt, SearchBar } from './components/Overlays.js';
import { Panel } from './components/Panel.js';
import { Sidebar } from './components/Sidebar.js';
import { StatusBar } from './components/StatusBar.js';
import { useCronCompletion } from './hooks/useCronCompletion.js';
import { useDashboardController } from './hooks/useDashboardController.js';
import { useDashboardData } from './hooks/useDashboardData.js';
import { useTerminalSize } from './hooks/useTerminalSize.js';
import { getLayout } from './layout.js';
import { startupQuote } from './messages.js';
import { AccountsPage } from './pages/AccountsPage.js';
import { CronsPage } from './pages/CronsPage.js';
import { DatabasePage } from './pages/DatabasePage.js';
import { GuildsPage } from './pages/GuildsPage.js';
import { LogsPage } from './pages/LogsPage.js';
import { MetricsPage } from './pages/MetricsPage.js';
import { OverviewPage } from './pages/OverviewPage.js';
import { QueuePage } from './pages/QueuePage.js';
import { SettingsPage } from './pages/SettingsPage.js';
import { C } from './theme.js';
import { BOT_VERSION } from './version.js';

/** Composición del panel: los datos viven en `hooks/`, cada sección en `pages/` y las piezas compartidas en `components/`. */
export default function App() {
	const [notice, setNotice] = useState('');
	const terminalSize = useTerminalSize();
	const { maxListRows, maxCronRows, sidebarWidth, accountColumnWidths } = getLayout(terminalSize);

	const { botReady, botError, logs, legacyLogs, overview, accounts, guilds, setGuilds, crons, setCrons, database, metrics, refresh } =
		useDashboardData(setNotice);
	const completion = useCronCompletion(crons);
	const ui = useDashboardController({ logs, accounts, guilds, crons, setGuilds, setCrons, refresh, setNotice, maxListRows });

	const client = getBotClient();
	const botName = client?.user?.tag ?? client?.user?.username ?? 'CapyGG';
	const botUserId = client?.user?.id ?? null;

	// La URL solo cambia si cambia la identidad del usuario del bot.
	const avatarUrl = useMemo(
		() =>
			client?.user?.displayAvatarURL({
				extension: 'png',
				size: 128
			}) ?? null,
		[botUserId]
	);

	// Todo lo que puede mover el avatar de lugar: tamaño de la terminal y ancho de la columna de texto de al lado.
	const avatarLayoutKey = `${terminalSize.columns}x${terminalSize.rows}|${botName}|${botError ? 'error' : botReady ? 'ready' : 'connecting'}`;

	const queue = riotRequestQueue.getSnapshot();
	const isWorking = crons.some((job) => job.running) || queue.active > 0 || queue.pending > 0;

	const renderPage = () => {
		switch (ui.page) {
			case 'overview':
				return <OverviewPage data={overview} logs={legacyLogs} maxLogRows={Math.max(2, Math.min(12, terminalSize.rows - 22))} />;
			case 'logs':
				return (
					<LogsPage
						logFilter={ui.logFilter}
						logTypeFilter={ui.logTypeFilter}
						logGuildFilter={ui.logGuildFilter}
						logUserFilter={ui.logUserFilter}
						logTimeFilter={ui.logTimeFilter}
						filteredLogs={ui.filteredLogs}
						filterText={ui.filterText}
						maxListRows={maxListRows}
						selectedIndex={ui.selectedIndex}
						expandedLogIndex={ui.expandedLogIndex}
					/>
				);
			case 'users':
				return (
					<AccountsPage
						usersOnly
						visibleAccounts={ui.visibleAccounts}
						accountColumnWidths={accountColumnWidths}
						selectedIndex={ui.selectedIndex}
						maxListRows={maxListRows}
						accountDetail={ui.accountDetail}
						accountAction={ui.accountAction}
					/>
				);
			case 'accounts':
				return (
					<AccountsPage
						visibleAccounts={ui.visibleAccounts}
						accountColumnWidths={accountColumnWidths}
						selectedIndex={ui.selectedIndex}
						maxListRows={maxListRows}
						accountDetail={ui.accountDetail}
						accountAction={ui.accountAction}
					/>
				);
			case 'guilds':
				return <GuildsPage visibleGuilds={ui.visibleGuilds} selectedIndex={ui.selectedIndex} maxListRows={maxListRows} />;
			case 'queue':
				return <QueuePage />;
			case 'crons':
				return <CronsPage visibleCrons={ui.visibleCrons} selectedIndex={ui.selectedIndex} maxCronRows={maxCronRows} />;
			case 'metrics':
				return <MetricsPage metrics={metrics} />;
			case 'database':
				return <DatabasePage database={database} />;
			case 'settings':
				return <SettingsPage />;
		}
	};

	return (
		<Box flexDirection="column" paddingX={1} width={terminalSize.columns} height={terminalSize.rows}>
			<PersistentHeader
				botName={botName}
				avatarUrl={avatarUrl}
				avatarLayoutKey={avatarLayoutKey}
				botError={botError}
				botReady={botReady}
				quote={startupQuote}
				version={BOT_VERSION}
				quoteWidth={Math.max(24, terminalSize.columns - 12)}
				busy={isWorking}
				completion={completion}
			/>

			<ActivityLine crons={crons} completion={completion} />

			<Box flexDirection="row" flexGrow={1} flexShrink={1} minHeight={0} marginTop={1}>
				<Box flexGrow={1} flexShrink={1} minHeight={0} flexDirection="column">
					{botError ? (
						<Panel title="Startup failed" borderColor={C.red}>
							<Text color={C.red}>{botError}</Text>
							<Text color={C.muted}>Check your .env configuration and restart with npm run tui.</Text>
						</Panel>
					) : (
						renderPage()
					)}
				</Box>

				<Sidebar crons={crons} page={ui.page} sidebarWidth={sidebarWidth} />
			</Box>

			{notice.length > 0 && (
				<Box marginTop={1}>
					<Text color={C.yellow}>{notice}</Text>
				</Box>
			)}

			{ui.searchMode && <SearchBar search={ui.search} />}

			{ui.paletteOpen && <CommandPalette paletteQuery={ui.paletteQuery} paletteItems={ui.paletteItems} paletteIndex={ui.paletteIndex} />}

			{ui.confirm && <ConfirmPrompt confirm={ui.confirm} cronName={ui.visibleCrons[ui.selectedIndex]?.name} accountAction={ui.accountAction ?? undefined} accountName={ui.accountDetail?.gameName + '#' + ui.accountDetail?.tagLine} />}

			<StatusBar botReady={botReady} botError={botError} metrics={metrics} />
		</Box>
	);
}
