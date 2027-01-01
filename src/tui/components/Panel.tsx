import type { ReactNode } from 'react';
import { Box, Text } from 'ink';
import { short } from '../format.js';
import { C } from '../theme.js';

export function Panel({
	title,
	children,
	flexGrow = 1,
	borderColor = C.border,
	width
}: {
	title: string;
	children: ReactNode;
	flexGrow?: number;
	borderColor?: string;
	width?: number;
}) {
	return (
		<Box
			flexDirection="column"
			flexGrow={flexGrow}
			flexShrink={1}
			minWidth={0}
			borderStyle="round"
			borderColor={borderColor}
			paddingX={1}
			paddingY={0}
			width={width}
		>
			<Box marginBottom={0}>
				<Text color={C.cyan} bold wrap="truncate-end">
					{width === undefined ? title.toUpperCase() : short(title.toUpperCase(), Math.max(1, width - 4))}
				</Text>
			</Box>
			{children}
		</Box>
	);
}

export function Stat({ label, value, accent = C.text, width }: { label: string; value: string | number; accent?: string; width: number }) {
	const innerWidth = Math.max(1, width - 4);
	return (
		<Box flexDirection="column" borderStyle="round" borderColor={C.border} paddingX={1} width={width} flexShrink={0}>
			<Text color={C.muted}>{short(label.toUpperCase(), innerWidth)}</Text>
			<Text color={accent} bold wrap="truncate-end">
				{short(String(value), innerWidth)}
			</Text>
		</Box>
	);
}
