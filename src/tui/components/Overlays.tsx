import { Box, Text } from 'ink';
import { NAV } from '../navigation.js';
import { C } from '../theme.js';

export function SearchBar({ search }: { search: string }) {
	return (
		<Box borderStyle="round" borderColor={C.cyan} paddingX={1}>
			<Text color={C.cyan}>SEARCH &gt; </Text>
			<Text color={C.text}>{search}</Text>
			<Text color={C.muted}> Enter apply · Esc cancel</Text>
		</Box>
	);
}

export function CommandPalette({
	paletteQuery,
	paletteItems,
	paletteIndex
}: {
	paletteQuery: string;
	paletteItems: ReadonlyArray<(typeof NAV)[number]>;
	paletteIndex: number;
}) {
	return (
		<Box borderStyle="round" borderColor={C.purple} paddingX={1} flexDirection="column">
			<Text color={C.purple} bold>
				COMMAND PALETTE · {paletteQuery || 'type to search'}
			</Text>

			{paletteItems.map((item, index) => (
				<Text key={item.id} color={index === paletteIndex ? C.cyan : C.text} backgroundColor={index === paletteIndex ? '#26364A' : undefined}>
					{index === paletteIndex ? '> ' : '  '}
					{item.label}
				</Text>
			))}

			{paletteItems.length === 0 && <Text color={C.muted}>No matching section.</Text>}
		</Box>
	);
}

export function ConfirmPrompt({ confirm, cronName, accountAction, accountName }: { confirm: 'quit' | 'cron' | 'accountAction'; cronName?: string; accountAction?: string; accountName?: string }) {
	const message = confirm === 'quit'
		? 'Stop the bot and exit? [y/N]'
		: confirm === 'cron'
			? `Execute ${cronName ?? 'selected cron'} now? [y/N]`
			: `Execute ${accountAction ?? 'action'} on ${accountName ?? 'selected account'}? [y/N]`;

	return (
		<Box borderStyle="round" borderColor={C.yellow} paddingX={1}>
			<Text color={C.yellow} bold>{message}</Text>
		</Box>
	);
}
