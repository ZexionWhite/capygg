import { Box, Text } from 'ink';
import type { LogEntry } from '../../lib/telemetry.js';
import { formatDuration, formatTime, type OverviewData } from '../data.js';
import { levelColor, short } from '../format.js';
import { Panel, Stat } from '../components/Panel.js';
import { C } from '../theme.js';

export function OverviewPage({ data, logs, maxLogRows }: { data: OverviewData | null; logs: LogEntry[]; maxLogRows: number }) {
	return (
		<Box flexDirection="column" flexGrow={1}>
			<Box flexDirection="row" marginBottom={1}>
				<Stat label="Accounts" value={data?.accounts ?? '—'} accent={C.cyan} />
				<Stat label="Servers" value={data?.guilds ?? '—'} accent={C.purple} />
				<Stat label="Pending verify" value={data?.pendingVerifications ?? '—'} accent={C.yellow} />
				<Stat label="Matches" value={data?.matches ?? '—'} accent={C.green} />
			</Box>

			<Box flexDirection="row" marginBottom={1}>
				<Stat label="Uptime" value={data ? formatDuration(data.uptimeSeconds) : '—'} accent={C.green} />
				<Stat label="Gateway ping" value={data && data.ping >= 0 ? `${data.ping}ms` : '—'} accent={C.cyan} />
				<Stat label="Process RAM" value={data ? `${data.memoryMb}MB / ${data.totalMemoryMb}MB` : '—'} accent={C.yellow} />
				<Stat
					label="CPU usage"
					value={data?.cpuPercent === null || data?.cpuPercent === undefined ? 'Sampling…' : `${data.cpuPercent}%`}
					accent={C.purple}
				/>
			</Box>

			<Box marginBottom={1}>
				<Text color={C.muted}>
					{' '}
					Slash commands this session: {data?.commands ?? 0} · Match participants stored:{' '}
					{(data?.participants ?? 0).toLocaleString('en-US')}
				</Text>
			</Box>

			<Panel title="Live console · latest events" flexGrow={1}>
				{logs.slice(-maxLogRows).map((entry) => (
					<Box key={entry.id} flexDirection="row">
						<Text color={C.muted}>{formatTime(entry.timestamp)} </Text>
						<Text color={levelColor(entry.level)} bold>
							{entry.level.toUpperCase().padEnd(5)}{' '}
						</Text>
						<Text color={C.muted}>[{short(entry.scope, 14)}] </Text>
						<Text color={C.text}>
							{short(entry.message.replace(/\s+/g, ' '), Math.max(18, Math.floor((process.stdout.columns ?? 120) * 0.5)))}
						</Text>
					</Box>
				))}
				{logs.length === 0 && <Text color={C.muted}>Waiting for application events…</Text>}
			</Panel>
		</Box>
	);
}
