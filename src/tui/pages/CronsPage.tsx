import { Box, Text } from 'ink';
import type { CronJobSnapshot } from '../../lib/scheduler.js';
import { formatTime } from '../data.js';
import { CRON_CATEGORIES, getCronPresentation, humanizeCronExpression } from '../cron-presentation.js';
import { short, windowStart } from '../format.js';
import { Panel } from '../components/Panel.js';
import { C } from '../theme.js';

interface CronsPageProps {
	visibleCrons: CronJobSnapshot[];
	selectedIndex: number;
	maxCronRows: number;
	compact: boolean;
	contentWidth: number;
}

export function CronsPage({ visibleCrons, selectedIndex, maxCronRows, compact, contentWidth }: CronsPageProps) {
	const start = windowStart(visibleCrons.length, selectedIndex, maxCronRows);
	const jobsToRender = visibleCrons.slice(start, start + maxCronRows);

	const groupedJobs = CRON_CATEGORIES.map((category) => ({
		category,
		jobs: jobsToRender.filter((job) => getCronPresentation(job.name).category === category)
	})).filter((group) => group.jobs.length > 0);

	return (
		<Panel title={`Schedulers · ${visibleCrons.length} jobs`}>
			<Box flexDirection="row" marginBottom={1}>
				<Text color={C.muted}>{short(compact ? '↑↓ select · E run · / search' : '↑↓ select · E execute selected job · / search', contentWidth - 4)}</Text>
			</Box>

			{groupedJobs.map(({ category, jobs }) => (
				<Box key={category} flexDirection="column" marginBottom={1}>
					<Text color={C.purple} bold>
						{category}
					</Text>

					{jobs.map((job) => {
						const index = visibleCrons.indexOf(job);
						const presentation = getCronPresentation(job.name);
						const scheduleSummary = job.managed
							? compact
								? 'BullMQ'
								: 'Durable BullMQ schedule · worker concurrency 1'
							: compact
								? `Runs ${job.runCount} · Fail ${job.failureCount}`
								: `Runs: ${job.runCount} · Failures: ${job.failureCount} · Last: ${formatTime(job.lastRunAt)} · Next: ${formatTime(job.nextRunAt)}`;

						return (
							<Box
								key={job.name}
								flexDirection="column"
								paddingX={1}
								borderStyle={index === selectedIndex ? 'round' : undefined}
								borderColor={index === selectedIndex ? C.cyan : undefined}
							>
								<Box flexDirection="row" justifyContent="space-between">
									<Text color={index === selectedIndex ? C.cyan : C.text} bold>
										{presentation.title}
									</Text>

									<Text color={job.running ? C.yellow : job.lastStatus === 'failed' ? C.red : job.managed ? C.cyan : C.green}>
										{job.running ? 'RUNNING' : job.lastStatus.toUpperCase()}
									</Text>
								</Box>

								{!compact && <Text color={C.muted}>{short(presentation.description, contentWidth - 8)}</Text>}

								<Text color={C.muted}>
									{short(
										`${humanizeCronExpression(job.expression)}${job.timezone ? ` · ${job.timezone}` : ''} · ${scheduleSummary}`,
										Math.max(12, contentWidth - 8)
									)}
								</Text>

								{job.lastSummary !== null && job.lastSummary !== '' && (
									<Text color={C.muted}>Result: {short(job.lastSummary, Math.max(12, Math.min(compact ? 48 : 100, contentWidth - 14)))}</Text>
								)}
							</Box>
						);
					})}
				</Box>
			))}

			{visibleCrons.length === 0 && <Text color={C.muted}>No cron jobs match the current search.</Text>}
		</Panel>
	);
}
