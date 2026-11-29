import { Box, Text } from 'ink';
import { Panel } from '../components/Panel.js';
import { C } from '../theme.js';

interface DatabasePageProps {
	database: Record<string, number>;
}

export function DatabasePage({ database }: DatabasePageProps) {
	return (
		<Panel title="SQLite · Prisma record counts">
			{Object.entries(database).map(([name, count]) => (
				<Box key={name} flexDirection="row" justifyContent="space-between">
					<Text color={C.text}>{name.replace(/([A-Z])/g, ' $1').toUpperCase()}</Text>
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
