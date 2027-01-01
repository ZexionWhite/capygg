import { Box, Text } from 'ink';
import { Panel } from '../components/Panel.js';
import type { InfrastructureStatus } from '../data.js';
import { short } from '../format.js';
import { C } from '../theme.js';

interface DatabasePageProps {
	database: Record<string, number>;
	infrastructure: InfrastructureStatus;
	contentWidth: number;
}

function ConnectionStatus({ label, check }: { label: string; check: InfrastructureStatus['database'] }) {
	const color = check.state === 'connected' ? C.green : check.state === 'disconnected' ? C.red : C.yellow;
	const state = check.state.toUpperCase();
	const latency = check.latencyMs === null ? '' : ` · ${check.latencyMs} ms`;

	return (
		<Text color={color}>
			{label}: {state}{latency}
		</Text>
	);
}

export function DatabasePage({ database, infrastructure, contentWidth }: DatabasePageProps) {
	return (
		<Panel title="PostgreSQL · connections and record counts">
			<Box flexDirection="row" justifyContent="space-between">
				<ConnectionStatus label="PostgreSQL" check={infrastructure.database} />
				<ConnectionStatus label="Redis" check={infrastructure.redis} />
			</Box>
			<Text color={C.muted}>Last checked: {new Date(infrastructure.checkedAt).toLocaleTimeString('en-GB', { hour12: false })}</Text>

			{Object.entries(database).map(([name, count]) => (
				<Box key={name} flexDirection="row" justifyContent="space-between">
					<Text color={C.text}>{short(name.replace(/([A-Z])/g, ' $1').toUpperCase(), Math.max(12, contentWidth - 16))}</Text>
					<Text color={C.cyan} bold>
						{count.toLocaleString('en-US')}
					</Text>
				</Box>
			))}

			{!Object.keys(database).length && <Text color={C.muted}>Loading database statistics…</Text>}

			<Box marginTop={1}>
				<Text color={C.muted}>Counts are read-only. No database mutations are exposed in the TUI.</Text>
			</Box>
		</Panel>
	);
}
