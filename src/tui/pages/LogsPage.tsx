import { Box, Text } from 'ink';
import { short } from '../format.js';
import { Panel } from '../components/Panel.js';
import { C } from '../theme.js';
import type { LogEvent, LogFilter } from '../../lib/logging/events.js';
import { EVENT_TYPE_LABELS, EVENT_TYPE_COLORS, eventSummary, eventDetails } from '../../lib/logging/events.js';

interface LogsPageProps {
	logFilter: LogFilter;
	logTypeFilter: LogEvent['type'] | 'all';
	logGuildFilter: string;
	logUserFilter: string;
	logTimeFilter: 'all' | '1h' | '6h' | '24h';
	filteredLogs: LogEvent[];
	filterText: string;
	maxListRows: number;
	selectedIndex: number;
	expandedLogIndex: number | null;
}

function typeBadge(type: LogEvent['type']) {
	const label = EVENT_TYPE_LABELS[type];
	const color = EVENT_TYPE_COLORS[type];
	return <Text color={color} bold> {label.padEnd(7)} </Text>;
}

function formatTimestamp(ts: number) {
	const date = new Date(ts);
	return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}:${String(date.getSeconds()).padStart(2, '0')}.${String(date.getMilliseconds()).padStart(3, '0')}`;
}

export function LogsPage({
	logFilter,
	logTypeFilter,
	logGuildFilter,
	logUserFilter,
	logTimeFilter,
	filteredLogs,
	filterText,
	maxListRows,
	selectedIndex,
	expandedLogIndex
}: LogsPageProps) {
	const visibleStart = Math.max(0, filteredLogs.length - maxListRows - selectedIndex);
	const visibleEnd = Math.max(0, filteredLogs.length - maxListRows - selectedIndex) + maxListRows;
	const visibleLogs = filteredLogs.slice(visibleStart, visibleEnd);

	const filterParts: string[] = [];
	if (logFilter !== 'all') filterParts.push(`level=${logFilter}`);
	if (logTypeFilter !== 'all') filterParts.push(`type=${logTypeFilter}`);
	if (logGuildFilter !== 'all') filterParts.push(`guild=${short(logGuildFilter, 12)}`);
	if (logUserFilter !== 'all') filterParts.push(`user=${short(logUserFilter, 12)}`);
	if (logTimeFilter !== 'all') filterParts.push(`time=${logTimeFilter}`);
	const filterDisplay = filterParts.length ? filterParts.join(' · ') : 'none';

	return (
		<Panel title={`Logs · ${filteredLogs.length} events · filters: ${filterDisplay}`}>
			<Box flexDirection="row" marginBottom={1}>
				<Text color={C.muted}>Text: </Text>
				<Text color={C.cyan}>{filterText || 'none'}</Text>
				<Text color={C.muted}> · F level · T type · G guild · U user · Y time · Space expand · X copy · ⇧E export · C clear</Text>
			</Box>

			{visibleLogs.map((event, idx) => {
				const absoluteIndex = visibleStart + idx;
				const isSelected = absoluteIndex === selectedIndex;
				const isExpanded = expandedLogIndex === absoluteIndex;

				const bg = isSelected ? C.border : 'transparent';
				const prefix = isSelected ? '▸ ' : '  ';

				return (
					<Box key={event.timestamp} flexDirection="column" backgroundColor={bg}>
						<Box flexDirection="row">
							<Text color={isSelected ? C.cyan : C.muted}>{prefix}{formatTimestamp(event.timestamp)} </Text>
							{typeBadge(event.type)}
							<Text color={C.muted}> {short(eventSummary(event), Math.max(20, (process.stdout.columns ?? 120) - 50))}</Text>
						</Box>

						{isExpanded && (
							<Box marginLeft={2} marginTop={1} marginBottom={1} flexDirection="column">
								{eventDetails(event).map((line, i) => (
									<Box key={i} flexDirection="row" marginLeft={2}>
										<Text color={C.muted}>│ </Text>
										<Text color={C.text}>{line}</Text>
									</Box>
								))}
							</Box>
						)}
					</Box>
				);
			})}

			{filteredLogs.length === 0 && <Box marginTop={1}><Text color={C.muted}>No logs match the current filters.</Text></Box>}
		</Panel>
	);
}
