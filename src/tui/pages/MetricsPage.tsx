import { Box, Text } from 'ink';
import type { getMetricsSnapshot } from '../data.js';
import { formatMs, providerLabel, requestsPerMinuteColor, short, sparkline } from '../format.js';
import { Panel, Stat } from '../components/Panel.js';
import { C } from '../theme.js';

interface MetricsPageProps {
	metrics: ReturnType<typeof getMetricsSnapshot>;
	compact: boolean;
	contentWidth: number;
	statWidth: number;
}

export function MetricsPage({ metrics, compact, contentWidth, statWidth }: MetricsPageProps) {
	const totalRequests = metrics.reduce((sum, metric) => sum + metric.totalRequests, 0);
	const requestsLastMinute = metrics.reduce((sum, metric) => sum + metric.requestsPerMinute, 0);
	const recentErrors = metrics.reduce((sum, metric) => sum + metric.errorsLastMinute, 0);
	const recent429 = metrics.reduce((sum, metric) => sum + metric.rateLimitedLastMinute, 0);

	if (compact) {
		return (
			<Box flexDirection="column" flexGrow={1}>
				<Text color={C.text}>RPM {requestsLastMinute} · Session {totalRequests} requests</Text>
				<Text color={C.muted}>Errors (60s) {recentErrors} · Rate limits (60s) {recent429}</Text>
				<Panel title="Provider metrics · rolling 60 seconds" flexGrow={1}>
					{metrics.map((metric) => (
						<Box key={metric.provider} flexDirection="column" marginBottom={1}>
							<Box flexDirection="row" justifyContent="space-between">
								<Text color={C.text} bold>{providerLabel(metric.provider)}</Text>
								<Text color={requestsPerMinuteColor(metric.requestsPerMinute)}>
									{metric.requestsPerMinute}/m · {metric.errorRate}% errors
								</Text>
							</Box>
							<Text color={C.muted}>
								AVG {formatMs(metric.averageLatencyMs)} · P95 {formatMs(metric.p95LatencyMs)} ·{' '}
								{metric.lastStatus === null ? 'NO HTTP DATA' : `HTTP ${metric.lastStatus}`}
							</Text>
						</Box>
					))}
				</Panel>
			</Box>
		);
	}

	return (
		<Box flexDirection="column" flexGrow={1}>
			<Box flexDirection="row" marginBottom={1}>
				<Stat label="Requests / min" value={requestsLastMinute} accent={C.cyan} width={statWidth} />
				<Stat label="Session requests" value={totalRequests} accent={C.green} width={statWidth} />
				<Stat label="Errors · 60s" value={recentErrors} accent={recentErrors ? C.red : C.green} width={statWidth} />
				<Stat label="Rate limits · 60s" value={recent429} accent={recent429 ? C.yellow : C.green} width={statWidth} />
			</Box>

			<Panel title="Provider performance · rolling 60 seconds" flexGrow={1}>
				<Box flexDirection="row">
					<Text color={C.cyan} bold>
						{'PROVIDER'.padEnd(19)}
						{'ACTIVITY'.padEnd(16)}
						{'RPM'.padEnd(7)}
						{'TOTAL'.padEnd(8)}
						{'ERR'.padEnd(6)}
						{'429'.padEnd(6)}
						{'ERR%'.padEnd(7)}
					</Text>
				</Box>

				{metrics.map((metric) => (
					<Box key={metric.provider} flexDirection="row">
						<Text color={C.text}>{providerLabel(metric.provider).padEnd(19)}</Text>
						<Text color={C.cyan}>{sparkline(metric.requestsByInterval).padEnd(16)}</Text>
						<Text color={requestsPerMinuteColor(metric.requestsPerMinute)}>{String(metric.requestsPerMinute).padEnd(7)}</Text>
						<Text color={C.text}>{String(metric.totalRequests).padEnd(8)}</Text>
						<Text color={metric.errors ? C.red : C.text}>{String(metric.errors).padEnd(6)}</Text>
						<Text color={metric.rateLimited ? C.yellow : C.text}>{String(metric.rateLimited).padEnd(6)}</Text>
						<Text color={metric.errorRate > 5 ? C.red : C.text}>{`${metric.errorRate}%`.padEnd(7)}</Text>
					</Box>
				))}

				<Box marginTop={1}>
					<Text color={C.muted}>
						Activity sparkline: 12 buckets × 5 seconds. Error and 429 totals are session-wide; recent counters are shown above.
					</Text>
				</Box>
			</Panel>

			<Box flexDirection="row" marginTop={1}>
				<Panel title="Latency" width={Math.floor(contentWidth / 2)}>
					{metrics.map((metric) => (
						<Box key={metric.provider} flexDirection="row" justifyContent="space-between">
							<Text color={C.text}>{providerLabel(metric.provider)}</Text>
							<Text color={C.cyan}>
								AVG {formatMs(metric.averageLatencyMs)} · P95 {formatMs(metric.p95LatencyMs)}
							</Text>
						</Box>
					))}
				</Panel>

				<Panel title="Last HTTP response" width={Math.floor(contentWidth / 2)}>
					{metrics.map((metric) => (
						<Box key={metric.provider} flexDirection="row" justifyContent="space-between">
							<Text color={C.text}>{providerLabel(metric.provider)}</Text>
							<Text
								color={
									metric.lastStatus === null
										? C.muted
										: metric.lastStatus >= 500
											? C.red
											: metric.lastStatus >= 400
												? C.yellow
												: C.green
								}
							>
								{metric.lastStatus === null ? 'NO DATA' : `HTTP ${metric.lastStatus}`}
							</Text>
						</Box>
					))}
				</Panel>
			</Box>

			<Box marginTop={1}>
				<Text color={C.muted}>
					{short('HTTP/REST request boundaries only. Cached reads are excluded; Discord Gateway heartbeat frames are not REST requests.', contentWidth - 4)}
				</Text>
			</Box>
		</Box>
	);
}
