import { Box, Text } from 'ink';
import { NAV } from '../navigation.js';
import { short } from '../format.js';
import { C } from '../theme.js';

export function SearchBar({ search, width }: { search: string; width: number }) {
	return (
		<Box borderStyle="round" borderColor={C.cyan} paddingX={1} width={width}>
			<Text color={C.cyan}>SEARCH &gt; </Text>
			<Text color={C.text}>{short(search, Math.max(1, width - 24))}</Text>
			<Text color={C.muted}> Enter apply · Esc cancel</Text>
		</Box>
	);
}

export function CommandPalette({
	paletteQuery,
	paletteItems,
	paletteIndex,
	width
}: {
	paletteQuery: string;
	paletteItems: ReadonlyArray<(typeof NAV)[number]>;
	paletteIndex: number;
	width: number;
}) {
	const visibleCount = 6;
	const start = Math.max(0, Math.min(paletteIndex - visibleCount + 1, paletteItems.length - visibleCount));
	const visibleItems = paletteItems.slice(start, start + visibleCount);

	return (
		<Box borderStyle="round" borderColor={C.purple} paddingX={1} flexDirection="column" width={width}>
			<Text color={C.purple} bold>
				{short(`COMMAND PALETTE · ${paletteQuery || 'type to search'}`, width - 4)}
			</Text>

			{visibleItems.map((item, offset) => {
				const index = start + offset;
				return (
					<Text
						key={item.id}
						color={index === paletteIndex ? C.cyan : C.text}
						backgroundColor={index === paletteIndex ? '#26364A' : undefined}
					>
						{short(`${index === paletteIndex ? '> ' : '  '}${item.key} · ${item.label}`, width - 4)}
					</Text>
				);
			})}

			{paletteItems.length === 0 && <Text color={C.muted}>No matching section.</Text>}
			{paletteItems.length > visibleCount && (
				<Text
					color={C.muted}
				>{`${start + 1}-${Math.min(start + visibleCount, paletteItems.length)} of ${paletteItems.length} · ↑↓ select`}</Text>
			)}
		</Box>
	);
}

export function ConfirmPrompt({
	confirm,
	cronName,
	accountAction,
	accountName,
	width
}: {
	confirm: 'quit' | 'cron' | 'accountAction';
	cronName?: string;
	accountAction?: string;
	accountName?: string;
	width: number;
}) {
	const message =
		confirm === 'quit'
			? 'Stop the bot and exit? [y/N]'
			: confirm === 'cron'
				? `Execute ${cronName ?? 'selected cron'} now? [y/N]`
				: `Execute ${accountAction ?? 'action'} on ${accountName ?? 'selected account'}? [y/N]`;

	return (
		<Box borderStyle="round" borderColor={C.yellow} paddingX={1} width={width}>
			<Text color={C.yellow} bold>
				{short(message, width - 4)}
			</Text>
		</Box>
	);
}
