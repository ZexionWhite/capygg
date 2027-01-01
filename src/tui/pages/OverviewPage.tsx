import { Box, Text } from 'ink';
import type { LogEntry } from '../../lib/telemetry.js';
import { formatDuration, formatTime, type OverviewData } from '../data.js';
import { fitColumn, levelColor, short } from '../format.js';
import { Panel, Stat } from '../components/Panel.js';
import { C } from '../theme.js';

export function OverviewPage({
	data,
	logs,
	maxLogRows,
	contentWidth,
	statWidth,
	compact
}: {
	data: OverviewData | null;
	logs: LogEntry[];
	maxLogRows: number;
	contentWidth: number;
	statWidth: number;
	compact: boolean;
}) {
	if (compact) {
		const stats = [
			['Accounts', String(data?.accounts ?? '—')],
			['Servers', String(data?.guilds ?? '—')],
			['Pending', String(data?.pendingVerifications ?? '—')],
			['Matches', String(data?.matches ?? '—')],
			['Uptime', data ? formatDuration(data.uptimeSeconds) : '—'],
			['Ping', data && data.ping >= 0 ? `${data.ping}ms` : '—'],
			['RAM', data ? `${data.memoryMb}/${data.totalMemoryMb}MB` : '—'],
			['CPU', data?.cpuPercent === null || data?.cpuPercent === undefined ? 'Sampling…' : `${data.cpuPercent}%`]
		];
		const pairWidth = Math.floor(contentWidth / 2);

		return (
			<Box flexDirection="column" flexGrow={1}>
				{Array.from({ length: 4 }, (_, row) => (
					<Box key={row} flexDirection="row">
						{stats.slice(row * 2, row * 2 + 2).map(([label, value]) => (
							<Text key={label} color={C.text}>{fitColumn(`${label}: ${value}`, pairWidth)}</Text>
						))}
					</Box>
				))}
				<Text color={C.muted}>
					{short(`Commands ${data?.commands ?? 0} · Participants ${(data?.participants ?? 0).toLocaleString('en-US')}`, contentWidth)}
				</Text>
				<Panel title="Live console · latest events" flexGrow={1}>
					{logs.slice(-maxLogRows).map((entry) => (
						<Text key={entry.id} color={C.text}>
							{short(`${formatTime(entry.timestamp)} ${entry.level.toUpperCase()} [${entry.scope}] ${entry.message.replace(/\s+/g, ' ')}`, contentWidth - 4)}
						</Text>
					))}
					{logs.length === 0 && <Text color={C.muted}>Waiting for application events…</Text>}
				</Panel>
			</Box>
		);
	}

	return (
		<Box flexDirection="column" flexGrow={1}>
			<Box flexDirection="row" marginBottom={1}>
				<Stat label="Accounts" value={data?.accounts ?? '—'} accent={C.cyan} width={statWidth} />
				<Stat label="Servers" value={data?.guilds ?? '—'} accent={C.purple} width={statWidth} />
				<Stat label="Pending verify" value={data?.pendingVerifications ?? '—'} accent={C.yellow} width={statWidth} />
				<Stat label="Matches" value={data?.matches ?? '—'} accent={C.green} width={statWidth} />
			</Box>

			<Box flexDirection="row" marginBottom={1}>
				<Stat label="Uptime" value={data ? formatDuration(data.uptimeSeconds) : '—'} accent={C.green} width={statWidth} />
				<Stat label="Gateway ping" value={data && data.ping >= 0 ? `${data.ping}ms` : '—'} accent={C.cyan} width={statWidth} />
				<Stat label="Process RAM" value={data ? `${data.memoryMb}/${data.totalMemoryMb}MB` : '—'} accent={C.yellow} width={statWidth} />
				<Stat
					label="CPU usage"
					value={data?.cpuPercent === null || data?.cpuPercent === undefined ? 'Sampling…' : `${data.cpuPercent}%`}
					accent={C.purple}
					width={statWidth}
				/>
			</Box>

			<Box marginBottom={1}><Text color={C.muted}>{short(`Slash commands ${data?.commands ?? 0} · Match participants ${(data?.participants ?? 0).toLocaleString('en-US')}`, contentWidth - 2)}</Text></Box>

			<Panel title="Live console · latest events" flexGrow={1}>
				{logs.slice(-maxLogRows).map((entry) => (
					<Box key={entry.id} flexDirection="row">
						<Text color={C.muted}>{formatTime(entry.timestamp)} </Text>
						<Text color={levelColor(entry.level)} bold>
							{entry.level.toUpperCase().padEnd(5)}{' '}
						</Text>
						<Text color={C.muted}>[{short(entry.scope, 14)}] </Text>
						<Text color={C.text}>
							{short(entry.message.replace(/\s+/g, ' '), Math.max(18, contentWidth - 34))}
						</Text>
					</Box>
				))}
				{logs.length === 0 && <Text color={C.muted}>Waiting for application events…</Text>}
			</Panel>
		</Box>
	);
}
