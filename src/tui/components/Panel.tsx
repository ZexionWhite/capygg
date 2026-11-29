import type { ReactNode } from 'react';
import { Box, Text } from 'ink';
import { C } from '../theme.js';

export function Panel({
	title,
	children,
	flexGrow = 1,
	borderColor = C.border
}: {
	title: string;
	children: ReactNode;
	flexGrow?: number;
	borderColor?: string;
}) {
	return (
		<Box flexDirection="column" flexGrow={flexGrow} borderStyle="round" borderColor={borderColor} paddingX={1} paddingY={0}>
			<Box marginBottom={0}>
				<Text color={C.cyan} bold>
					{title.toUpperCase()}
				</Text>
			</Box>
			{children}
		</Box>
	);
}

export function Stat({ label, value, accent = C.text }: { label: string; value: string | number; accent?: string }) {
	return (
		<Box flexDirection="column" borderStyle="round" borderColor={C.border} paddingX={1} flexGrow={1}>
			<Text color={C.muted}>{label.toUpperCase()}</Text>
			<Text color={accent} bold>
				{value}
			</Text>
		</Box>
	);
}
