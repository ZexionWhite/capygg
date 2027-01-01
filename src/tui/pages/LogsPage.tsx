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
	contentWidth: number;
	selectedIndex: number;
	expandedLogIndex: number | null;
}

function typeBadge(event: LogEvent) {
	const label = event.type === 'APP_LOG' ? event.level.toUpperCase() : EVENT_TYPE_LABELS[event.type];
	const color = event.type === 'APP_LOG'
		? event.level === 'error' || event.level === 'fatal' ? C.red : event.level === 'warn' ? C.yellow : EVENT_TYPE_COLORS[event.type]
		: EVENT_TYPE_COLORS[event.type];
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
	contentWidth,
	selectedIndex,
	expandedLogIndex
}: LogsPageProps) {
	const expandedEvent = expandedLogIndex === selectedIndex ? filteredLogs[selectedIndex] : undefined;
	const detailCapacity = expandedEvent ? Math.max(1, maxListRows - 2) : 0;
	const visibleCapacity = Math.max(1, maxListRows - detailCapacity - (expandedEvent ? 1 : 0));
	const visibleStart = Math.min(
		Math.max(0, selectedIndex - visibleCapacity + 1),
		Math.max(0, filteredLogs.length - visibleCapacity)
	);
	const visibleEnd = Math.min(filteredLogs.length, visibleStart + visibleCapacity);
	const visibleLogs = filteredLogs.slice(visibleStart, visibleEnd);
	const detailLines = expandedEvent ? eventDetails(expandedEvent).slice(0, detailCapacity) : [];
	const detailWidth = Math.max(20, contentWidth - 8);

	const filterParts: string[] = [];
	if (logFilter !== 'all') filterParts.push(`level=${logFilter}`);
	if (logTypeFilter !== 'all') filterParts.push(`type=${logTypeFilter}`);
	if (logGuildFilter !== 'all') filterParts.push(`guild=${short(logGuildFilter, 12)}`);
	if (logUserFilter !== 'all') filterParts.push(`user=${short(logUserFilter, 12)}`);
	if (logTimeFilter !== 'all') filterParts.push(`time=${logTimeFilter}`);
	const filterDisplay = filterParts.length ? filterParts.join(' · ') : 'none';
	const helpText = contentWidth < 100
		? 'F level · T type · G/U guild/user · Y time · Space detail · C reset'
		: 'F level · T type · G guild · U user · Y time · Space expand · X save · ⇧E export · C clear filters';

	return (
		<Panel title={short(`Logs · ${filteredLogs.length} events · filters: ${filterDisplay}`, Math.max(20, contentWidth - 4))}>
			<Box flexDirection="row" marginBottom={1}>
				<Text color={C.muted}>Text: </Text>
				<Text color={C.cyan}>{filterText || 'none'}</Text>
				<Text color={C.muted}> · {helpText}</Text>
			</Box>

			{visibleLogs.map((event, idx) => {
				const absoluteIndex = visibleStart + idx;
				const isSelected = absoluteIndex === selectedIndex;

				const bg = isSelected ? C.border : 'transparent';
				const prefix = isSelected ? '▸ ' : '  ';

				return (
					<Box key={`${event.timestamp}-${absoluteIndex}`} flexDirection="column" backgroundColor={bg}>
						<Box flexDirection="row">
							<Text color={isSelected ? C.cyan : C.muted}>{prefix}{formatTimestamp(event.timestamp)} </Text>
							{typeBadge(event)}
							<Text color={C.muted}> {short(eventSummary(event), Math.max(12, contentWidth - 28))}</Text>
						</Box>
					</Box>
				);
			})}

			{expandedEvent && detailLines.length > 0 && (
				<Box marginLeft={2} marginTop={1} flexDirection="column">
					{detailLines.map((line, i) => (
						<Box key={i} flexDirection="row">
							<Text color={C.muted}>│ </Text>
							<Text color={C.text}>{short(line, detailWidth)}</Text>
						</Box>
					))}
				</Box>
			)}

			{filteredLogs.length === 0 && <Box marginTop={1}><Text color={C.muted}>No logs match the current filters.</Text></Box>}
		</Panel>
	);
}
