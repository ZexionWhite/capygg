import { Box, Text } from 'ink';
import type { getMetricsSnapshot } from '../data.js';
import { providerShortLabel, requestsPerMinuteColor } from '../format.js';
import { C } from '../theme.js';

interface StatusBarProps {
	botReady: boolean;
	botError: string | null;
	metrics: ReturnType<typeof getMetricsSnapshot>;
}

export function StatusBar({ botReady, botError, metrics }: StatusBarProps) {
	return (
		<Box flexDirection="column" marginTop={1} borderStyle="round" borderColor={C.border} paddingX={1} flexShrink={0}>
			<Box flexDirection="row" justifyContent="space-between">
				<Box flexDirection="row">
					<Text color={botReady && !botError ? C.green : botError ? C.red : C.yellow}>
						{botReady && !botError ? '[OK] ' : botError ? '[ERROR] ' : '[WAIT] '}
					</Text>
					<Text color={C.muted}>
						{botReady && !botError ? 'ALL SYSTEMS OPERATIONAL' : botError ? 'SYSTEM STARTUP FAILED' : 'CONNECTING TO DISCORD…'}
					</Text>
				</Box>

				<Box flexDirection="row">
					{metrics.map((metric) => (
						<Box key={metric.provider} flexDirection="row">
							<Text color={C.muted}>{providerShortLabel(metric.provider)} </Text>
							<Text color={requestsPerMinuteColor(metric.requestsPerMinute)} bold>
								{metric.requestsPerMinute}/m
							</Text>
							<Text> </Text>
						</Box>
					))}
				</Box>
			</Box>

			<Text color={C.muted}>↑↓ select · Tab next section · / search · Ctrl+P command palette · R refresh · Q quit</Text>
		</Box>
	);
}
