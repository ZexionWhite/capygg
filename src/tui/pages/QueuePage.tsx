import { useEffect, useState } from 'react';
import { Box, Text } from 'ink';
import { riotRequestQueue } from '../../lib/riot/request-queue.js';
import { getDistributedRiotActiveCount } from '../../lib/riot/distributed-request-limiter.js';
import { formatMs, short } from '../format.js';
import { Panel, Stat } from '../components/Panel.js';
import { C } from '../theme.js';

export function QueuePage({
	compact = false,
	contentWidth,
	statWidth,
	thirdStatWidth
}: {
	compact?: boolean;
	contentWidth: number;
	statWidth: number;
	thirdStatWidth: number;
}) {
	const queue = riotRequestQueue.getSnapshot();
	const [globalActive, setGlobalActive] = useState<number | null>(null);
	const [redisError, setRedisError] = useState<string | null>(null);

	useEffect(() => {
		let mounted = true;
		const refresh = async () => {
			try {
				const active = await getDistributedRiotActiveCount();
				if (mounted) {
					setGlobalActive(active);
					setRedisError(null);
				}
			} catch (error) {
				if (mounted) setRedisError(error instanceof Error ? error.message : String(error));
			}
		};

		void refresh();
		const interval = setInterval(() => void refresh(), 2_000);
		return () => {
			mounted = false;
			clearInterval(interval);
		};
	}, []);

	const priorities = [
		{ key: 'critical', label: 'CRITICAL', color: C.red },
		{ key: 'normal', label: 'NORMAL', color: C.cyan },
		{ key: 'background', label: 'BACKGROUND', color: C.purple }
	] as const;

	const regions = Object.entries(queue.pendingByRegion).sort((a, b) => b[1] - a[1]);

	return (
		<Box flexDirection="column" flexGrow={1}>
			{compact ? (
				<Box flexDirection="column" marginBottom={1}>
					<Text color={C.text}>
						Slots {globalActive === null ? '—' : `${globalActive}/${queue.maxConcurrent}`} · Waiting {queue.pending} · Done {queue.completed} · Failed {queue.failed}
					</Text>
					<Text color={C.muted}>
						Oldest {formatMs(queue.oldestPendingMs)} · Rate gate {formatMs(queue.nextRateLimitDelayMs)} · Success{' '}
						{queue.completed + queue.failed > 0 ? `${((queue.completed / (queue.completed + queue.failed)) * 100).toFixed(1)}%` : '—'}
					</Text>
				</Box>
			) : (
				<>
					<Box flexDirection="row" marginBottom={1}>
						<Stat
							label="Global active slots"
							value={`${globalActive === null ? '—' : globalActive}/${queue.maxConcurrent}`}
							accent={globalActive === null ? C.yellow : globalActive > 0 ? C.green : C.cyan}
							width={statWidth}
						/>
						<Stat label="Waiting" value={queue.pending} accent={C.yellow} width={statWidth} />
						<Stat label="Completed" value={queue.completed} accent={C.cyan} width={statWidth} />
						<Stat label="Failed" value={queue.failed} accent={queue.failed > 0 ? C.red : C.green} width={statWidth} />
					</Box>

					<Box flexDirection="row" marginBottom={1}>
						<Stat label="Oldest wait" value={formatMs(queue.oldestPendingMs)} accent={queue.oldestPendingMs > 5_000 ? C.yellow : C.cyan} width={thirdStatWidth} />
						<Stat
							label="Rate-limit gate"
							value={formatMs(queue.nextRateLimitDelayMs)}
							accent={queue.nextRateLimitDelayMs > 0 ? C.yellow : C.green}
							width={thirdStatWidth}
						/>
						<Stat
							label="Success rate"
							value={`${queue.completed + queue.failed > 0 ? ((queue.completed / (queue.completed + queue.failed)) * 100).toFixed(1) : '—'}%`}
							accent={C.green}
							width={thirdStatWidth}
						/>
					</Box>
				</>
			)}

			<Panel title={`${compact ? 'Riot requests' : 'Local in-flight requests'} · ${queue.active}`} flexGrow={1}>
				{queue.activeRequests.map((request) => (
					compact ? (
						<Box key={`${request.region}-${request.method}-${request.startedAt}`} flexDirection="row" justifyContent="space-between">
							<Text color={C.cyan} bold>{request.method}</Text>
							<Text color={C.muted}>{request.region} · {formatMs(Date.now() - request.startedAt)}</Text>
							<Text color={request.priority === 'critical' ? C.red : request.priority === 'normal' ? C.cyan : C.purple}>
								{request.priority.toUpperCase()}
							</Text>
						</Box>
					) : (
					<Box key={`${request.region}-${request.method}-${request.startedAt}`} flexDirection="column" marginBottom={1}>
						<Box flexDirection="row" justifyContent="space-between">
							<Text color={C.cyan} bold>
								{request.method}
							</Text>
							<Text color={request.priority === 'critical' ? C.red : request.priority === 'normal' ? C.cyan : C.purple}>
								{request.priority.toUpperCase()}
							</Text>
						</Box>
						<Text color={C.muted}>
							{request.region} · Running for {formatMs(Date.now() - request.startedAt)}
						</Text>
					</Box>
					)
				))}

				{queue.activeRequests.length === 0 && (
					<Text color={C.muted}>
						{globalActive && globalActive > 0 ? 'The worker process currently holds the global Riot request slots.' : 'No local active requests.'}
					</Text>
				)}
			</Panel>

			<Box flexDirection="row" marginTop={1}>
				{compact ? (
					<>
						<Panel title="Priority" width={Math.floor(contentWidth / 2)}>
							<Text color={C.text}>C {queue.pendingByPriority.critical} · N {queue.pendingByPriority.normal} · B {queue.pendingByPriority.background}</Text>
						</Panel>
						<Panel title="Regions" width={Math.floor(contentWidth / 2)}>
							<Text color={C.text}>
								{regions.length ? regions.slice(0, 3).map(([region, count]) => `${region.toUpperCase()} ${count}`).join(' · ') : 'None waiting'}
								{regions.length > 3 ? ` · +${regions.length - 3}` : ''}
							</Text>
						</Panel>
					</>
				) : (
					<>
						<Panel title="Priority distribution" width={Math.floor(contentWidth / 2)}>
							{priorities.map(({ key, label, color }) => (
								<Box key={key} flexDirection="row" justifyContent="space-between">
									<Text color={color} bold>{label}</Text>
									<Text color={C.text}>{queue.pendingByPriority[key]} waiting</Text>
								</Box>
							))}
						</Panel>
						<Panel title="Waiting by region" width={Math.floor(contentWidth / 2)}>
							{regions.slice(0, 4).map(([region, count]) => (
								<Box key={region} flexDirection="row" justifyContent="space-between">
									<Text color={C.text}>{region.toUpperCase()}</Text>
									<Text color={C.cyan} bold>{count}</Text>
								</Box>
							))}
							{regions.length === 0 && <Text color={C.muted}>No requests waiting.</Text>}
							{regions.length > 4 && <Text color={C.muted}>+{regions.length - 4} more regions</Text>}
						</Panel>
					</>
				)}
			</Box>

			{!compact && <Box marginTop={1}><Text color={C.muted}>{short(`Requests are scheduled by priority and Riot rate-limit eligibility. Maximum global concurrency: ${queue.maxConcurrent}.`, contentWidth - 4)}</Text></Box>}
			{redisError && <Text color={C.red}>{short(`Could not read global request slots from Redis: ${redisError}`, contentWidth - 4)}</Text>}
		</Box>
	);
}
