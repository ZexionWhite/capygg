import { useEffect, useState } from 'react';
import { Text } from 'ink';
import type { CronJobSnapshot } from '../../lib/scheduler.js';
import { riotRequestQueue } from '../../lib/riot/request-queue.js';
import { WORKING_MESSAGES } from '../messages.js';
import { getCronPresentation } from '../cron-presentation.js';
import { C } from '../theme.js';
import type { CompletionMessage } from '../types.js';
import { short } from '../format.js';

export function ActivityLine({ crons, completion, width }: { crons: CronJobSnapshot[]; completion: CompletionMessage | null; width: number }) {
	const [queue, setQueue] = useState(() => riotRequestQueue.getSnapshot());
	const [visible, setVisible] = useState(true);
	const [messageIndex, setMessageIndex] = useState(0);

	useEffect(() => {
		const queueTimer = setInterval(() => {
			const nextQueue = riotRequestQueue.getSnapshot();

			setQueue((current) => (JSON.stringify(current) === JSON.stringify(nextQueue) ? current : nextQueue));
		}, 750);

		return () => {
			clearInterval(queueTimer);
		};
	}, []);

	const runningCrons = crons.filter((job) => job.running);
	const working = runningCrons.length > 0 || queue.active > 0 || queue.pending > 0;

	const blinking = working && !completion;

	useEffect(() => {
		if (!blinking) {
			setVisible(true);
			return;
		}

		const timer = setInterval(() => {
			setVisible((current) => !current);
		}, 500);

		return () => clearInterval(timer);
	}, [blinking]);

	useEffect(() => {
		if (!working) {
			setMessageIndex(0);
			return;
		}

		const timer = setInterval(() => {
			setMessageIndex((value) => (value + 1) % WORKING_MESSAGES.length);
		}, 4_000);

		return () => clearInterval(timer);
	}, [working]);

	const activeCron = runningCrons[0];
	const activeRequest = queue.activeRequests[0];

	let label = 'IDLE';
	let detail = 'All systems quiet. The capybara is chilling.';
	let accent = C.green;

	if (completion) {
		label = completion.success ? 'COMPLETED' : 'FAILED';
		detail = completion.text;
		accent = completion.success ? C.green : C.red;
	} else if (activeCron) {
		label = 'WORKING';
		detail = `${WORKING_MESSAGES[messageIndex]} · ${getCronPresentation(activeCron.name).title}${runningCrons.length > 1 ? ` +${runningCrons.length - 1} more` : ''}`;
		accent = C.yellow;
	} else if (activeRequest || queue.pending > 0) {
		label = 'WORKING';
		detail = `${WORKING_MESSAGES[messageIndex]} · ${
			activeRequest
				? `Riot · ${activeRequest.region} · ${activeRequest.method} · ${queue.pending} waiting`
				: `Riot queue · ${queue.pending} waiting · rate limit ${queue.nextRateLimitDelayMs}ms`
		}`;
		accent = C.cyan;
	}

	return (
		<Text>
			{' '}
			<Text color={accent} bold>
				{blinking ? (visible ? '✻ ' : '  ') : '● '}
				{label}
			</Text>
			<Text color={C.muted}>
				{'  '}
				{short(detail, Math.max(16, width - 18))}
			</Text>
			{working && (
				<Text color={C.muted}>
					{'  '}· Riot {queue.active}/{queue.maxConcurrent} slots
				</Text>
			)}
		</Text>
	);
}
