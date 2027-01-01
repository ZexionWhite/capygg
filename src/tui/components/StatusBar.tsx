import { Box, Text } from 'ink';
import type { getMetricsSnapshot } from '../data.js';
import { providerShortLabel, requestsPerMinuteColor } from '../format.js';
import { C } from '../theme.js';

interface StatusBarProps {
	botReady: boolean;
	botError: string | null;
	metrics: ReturnType<typeof getMetricsSnapshot>;
	compact: boolean;
}

export function StatusBar({ botReady, botError, metrics, compact }: StatusBarProps) {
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
							<Text color={C.muted}>
								{compact
									? ({ riot: 'R', discord: 'DC', ddragon: 'DD', communitydragon: 'CD' } as const)[metric.provider]
									: providerShortLabel(metric.provider)}{' '}
							</Text>
							<Text color={requestsPerMinuteColor(metric.requestsPerMinute)} bold>
								{metric.requestsPerMinute}/m
							</Text>
							<Text> </Text>
						</Box>
					))}
				</Box>
			</Box>

			<Text color={C.muted}>
				{compact ? '1-0 navigate · ↑↓ select · / search · Ctrl+P commands · Q quit' : '↑↓ select · Tab next section · / search · Ctrl+P command palette · R refresh · Q quit'}
			</Text>
		</Box>
	);
}
