import { memo } from 'react';
import { Box, Text } from 'ink';
import { PixelAvatar } from '../PixelAvatar.js';
import { CapybaraBubble } from './CapybaraBubble.js';
import { short } from '../format.js';
import { C } from '../theme.js';
import type { CompletionMessage } from '../types.js';

const ascii = [
	' ███   ███  ████  █   █  ███  ███',
	'█   █ █   █ █   █  █ █  █    █   ',
	'█     █████ ████    █   █ ██ █ ██',
	'█  ██ █   █ █       █   █  █ █  █',
	' ███  █   █ █       █    ███  ███'
];

export function Header({
	botName,
	avatarUrl,
	avatarLayoutKey,
	botError,
	botReady,
	quote,
	version,
	quoteWidth,
	busy,
	completion
}: {
	botName: string;
	avatarUrl: string | null;
	/** Cambia cuando algo mueve el avatar de lugar (tamaño de terminal, ancho del texto de al lado). */
	avatarLayoutKey: string;
	botError: string | null;
	botReady: boolean;
	quote: string;
	version: string;
	quoteWidth: number;
	busy: boolean;
	completion: CompletionMessage | null;
}) {
	return (
		<Box flexDirection="column" borderStyle="round" borderColor={C.border} paddingX={1} height={10} flexShrink={0} justifyContent="space-between">
			<Box flexDirection="row" justifyContent="space-between" alignItems="center" flexGrow={1}>
				<Box flexDirection="column">
					{ascii.map((line) => (
						<Text key={line} color={C.cyan} bold>
							{line}
						</Text>
					))}
				</Box>

				<Box flexDirection="row" alignItems="center">
					<CapybaraBubble busy={busy} completion={completion} />
					<PixelAvatar url={avatarUrl} size={12} layoutKey={avatarLayoutKey} />

					<Box flexDirection="column" marginLeft={1}>
						<Text color={C.text} bold>
							{short(botName, 22)}
						</Text>
						<Text color={botError ? C.red : botReady ? C.green : C.yellow}>
							{botError ? 'STARTUP ERROR' : botReady ? 'CONNECTED' : 'CONNECTING'}
						</Text>
						<Text color={C.muted}>v{version}</Text>
					</Box>
				</Box>
			</Box>

			<Box flexDirection="row">
				<Text color={C.muted} italic>
					{short(quote, quoteWidth)}
				</Text>
			</Box>
		</Box>
	);
}

/** El header casi nunca cambia: memoizado para no repintar el avatar en cada render del panel. */
export const PersistentHeader = memo(Header);
