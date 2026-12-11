import { Box, Text } from 'ink';
import { getRuntimeSettings } from '../data.js';
import { Panel } from '../components/Panel.js';
import { C } from '../theme.js';

export function SettingsPage() {
	return (
		<Panel title="Runtime configuration · secrets hidden">
			{getRuntimeSettings().map((setting) => (
				<Box key={setting.name} flexDirection="row">
					<Text color={C.cyan}>{setting.name.padEnd(34)}</Text>
					<Text color={C.text}>{setting.value}</Text>
				</Box>
			))}

			<Box marginTop={1}>
				<Text color={C.muted}>
					This first TUI release is intentionally read-only for environment settings. Edit your .env file and restart the process to apply
					changes.
				</Text>
			</Box>
		</Panel>
	);
}
