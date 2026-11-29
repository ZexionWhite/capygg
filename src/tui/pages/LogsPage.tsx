import { Box, Text } from 'ink';
import { formatTime } from '../data.js';
import { levelColor, short } from '../format.js';
import { Panel } from '../components/Panel.js';
import { C } from '../theme.js';
import type { LogEntry } from '../../lib/telemetry.js';
import type { LogFilter } from '../navigation.js';

interface LogsPageProps {
	logFilter: LogFilter;
	filteredLogs: LogEntry[];
	filterText: string;
	maxListRows: number;
	selectedIndex: number;
}

export function LogsPage({ logFilter, filteredLogs, filterText, maxListRows, selectedIndex }: LogsPageProps) {
	return (
		<Panel title={`Logs · ${logFilter.toUpperCase()} · ${filteredLogs.length} events`}>
			<Box flexDirection="row" marginBottom={1}>
				<Text color={C.muted}>Filter: </Text>
				<Text color={C.cyan}>{filterText || 'none'}</Text>
				<Text color={C.muted}> · F cycle level · / search · C clear filters</Text>
			</Box>

			{filteredLogs
				.slice(
					Math.max(0, filteredLogs.length - maxListRows - selectedIndex),
					Math.max(0, filteredLogs.length - maxListRows - selectedIndex) + maxListRows
				)
				.map((entry) => (
					<Box key={entry.id} flexDirection="row">
						<Text color={C.muted}>{formatTime(entry.timestamp)} </Text>
						<Text color={levelColor(entry.level)} bold>
							{entry.level.toUpperCase().padEnd(5)}{' '}
						</Text>
						<Text color={C.purple}>[{short(entry.scope, 18)}] </Text>
						<Text color={C.text}>{short(entry.message.replace(/\s+/g, ' '), Math.max(18, (process.stdout.columns ?? 120) - 48))}</Text>
					</Box>
				))}

			{filteredLogs.length === 0 && <Text color={C.muted}>No logs match the current filters.</Text>}
		</Panel>
	);
}
