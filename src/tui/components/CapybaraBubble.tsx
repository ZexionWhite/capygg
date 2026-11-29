import { useEffect, useState } from 'react';
import { Box, Text } from 'ink';
import { EASTER_EGGS, IDLE_MESSAGES, WORKING_MESSAGES, pickMessage } from '../messages.js';
import { short } from '../format.js';
import { C } from '../theme.js';
import type { CompletionMessage } from '../types.js';

export function CapybaraBubble({ busy, completion }: { busy: boolean; completion: CompletionMessage | null }) {
	const [message, setMessage] = useState('The capybaras are awake. Mostly.');

	useEffect(() => {
		if (completion) {
			setMessage(completion.text);
			return;
		}

		if (busy) {
			setMessage(pickMessage(WORKING_MESSAGES));
			return;
		}

		const update = () => {
			const pool = Math.random() < 0.12 ? EASTER_EGGS : IDLE_MESSAGES;
			setMessage(pickMessage(pool));
		};

		const timer = setInterval(update, 45_000);
		return () => clearInterval(timer);
	}, [busy, completion?.id]);

	useEffect(() => {
		if (!completion) return;

		const timer = setTimeout(() => {
			setMessage(pickMessage(IDLE_MESSAGES));
		}, 8_000);

		return () => clearTimeout(timer);
	}, [completion?.id]);

	return (
		<Box flexDirection="row" alignItems="center" marginRight={1}>
			<Box borderStyle="round" borderColor={completion ? (completion.success ? C.green : C.red) : C.border} paddingX={1} maxWidth={42}>
				<Text color={completion ? (completion.success ? C.green : C.red) : C.text} italic>
					{short(message, 36)}
				</Text>
			</Box>
			<Text color={C.border}> ◀</Text>
		</Box>
	);
}
