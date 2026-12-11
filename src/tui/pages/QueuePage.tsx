import { Box, Text } from 'ink';
import { riotRequestQueue } from '../../lib/riot/request-queue.js';
import { formatMs } from '../format.js';
import { Panel, Stat } from '../components/Panel.js';
import { C } from '../theme.js';

export function QueuePage() {
	const queue = riotRequestQueue.getSnapshot();

	const priorities = [
		{ key: 'critical', label: 'CRITICAL', color: C.red },
		{ key: 'normal', label: 'NORMAL', color: C.cyan },
		{ key: 'background', label: 'BACKGROUND', color: C.purple }
	] as const;

	const regions = Object.entries(queue.pendingByRegion).sort((a, b) => b[1] - a[1]);

	return (
		<Box flexDirection="column" flexGrow={1}>
			<Box flexDirection="row" marginBottom={1}>
				<Stat label="Active slots" value={`${queue.active}/${queue.maxConcurrent}`} accent={C.green} />
				<Stat label="Waiting" value={queue.pending} accent={C.yellow} />
				<Stat label="Completed" value={queue.completed} accent={C.cyan} />
				<Stat label="Failed" value={queue.failed} accent={queue.failed > 0 ? C.red : C.green} />
			</Box>

			<Box flexDirection="row" marginBottom={1}>
				<Stat label="Oldest wait" value={formatMs(queue.oldestPendingMs)} accent={queue.oldestPendingMs > 5_000 ? C.yellow : C.cyan} />
				<Stat
					label="Rate-limit gate"
					value={formatMs(queue.nextRateLimitDelayMs)}
					accent={queue.nextRateLimitDelayMs > 0 ? C.yellow : C.green}
				/>
				<Stat
					label="Success rate"
					value={`${queue.completed + queue.failed > 0 ? ((queue.completed / (queue.completed + queue.failed)) * 100).toFixed(1) : '—'}%`}
					accent={C.green}
				/>
			</Box>

			<Panel title={`In-flight requests · ${queue.active}/${queue.maxConcurrent}`} flexGrow={1}>
				{queue.activeRequests.map((request) => (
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
				))}

				{queue.activeRequests.length === 0 && <Text color={C.muted}>No active requests. The queue is taking a well-deserved nap.</Text>}
			</Panel>

			<Box flexDirection="row" marginTop={1}>
				<Panel title="Priority distribution">
					{priorities.map(({ key, label, color }) => (
						<Box key={key} flexDirection="row" justifyContent="space-between">
							<Text color={color} bold>
								{label}
							</Text>
							<Text color={C.text}>{queue.pendingByPriority[key]} waiting</Text>
						</Box>
					))}
				</Panel>

				<Panel title="Waiting by region">
					{regions.map(([region, count]) => (
						<Box key={region} flexDirection="row" justifyContent="space-between">
							<Text color={C.text}>{region.toUpperCase()}</Text>
							<Text color={C.cyan} bold>
								{count}
							</Text>
						</Box>
					))}
					{regions.length === 0 && <Text color={C.muted}>No requests waiting.</Text>}
				</Panel>
			</Box>

			<Box marginTop={1}>
				<Text color={C.muted}>
					Requests are scheduled by priority and Riot rate-limit eligibility. Maximum concurrency: {queue.maxConcurrent}.
				</Text>
			</Box>
		</Box>
	);
}
