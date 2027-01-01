import { Box, Text } from 'ink';
import { getRuntimeSettings } from '../data.js';
import { Panel } from '../components/Panel.js';
import { C } from '../theme.js';
import { short } from '../format.js';

export function SettingsPage({ contentWidth }: { contentWidth: number }) {
	return (
		<Panel title="Runtime configuration · secrets hidden">
			{getRuntimeSettings().map((setting) => (
				<Box key={setting.name} flexDirection="row">
					<Text color={C.cyan}>{setting.name.padEnd(34)}</Text>
					<Text color={C.text}>{short(setting.value, Math.max(16, contentWidth - 40))}</Text>
				</Box>
			))}

			<Box marginTop={1}>
				<Text color={C.muted}>
					{short('This TUI release is read-only for environment settings. Edit your .env file and restart the process to apply changes.', contentWidth - 4)}
				</Text>
			</Box>
		</Panel>
	);
}
