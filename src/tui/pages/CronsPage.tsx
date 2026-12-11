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
}

export function CronsPage({ visibleCrons, selectedIndex, maxCronRows }: CronsPageProps) {
	const start = windowStart(visibleCrons.length, selectedIndex, maxCronRows);
	const jobsToRender = visibleCrons.slice(start, start + maxCronRows);

	const groupedJobs = CRON_CATEGORIES.map((category) => ({
		category,
		jobs: jobsToRender.filter((job) => getCronPresentation(job.name).category === category)
	})).filter((group) => group.jobs.length > 0);

	return (
		<Panel title={`Schedulers · ${visibleCrons.length} jobs`}>
			<Box flexDirection="row" marginBottom={1}>
				<Text color={C.muted}>↑↓ select · E execute selected job · / search</Text>
			</Box>

			{groupedJobs.map(({ category, jobs }) => (
				<Box key={category} flexDirection="column" marginBottom={1}>
					<Text color={C.purple} bold>
						{category}
					</Text>

					{jobs.map((job) => {
						const index = visibleCrons.indexOf(job);
						const presentation = getCronPresentation(job.name);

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

									<Text color={job.running ? C.yellow : job.lastStatus === 'failed' ? C.red : C.green}>
										{job.running ? 'RUNNING' : job.lastStatus.toUpperCase()}
									</Text>
								</Box>

								<Text color={C.muted}>{presentation.description}</Text>

								<Text color={C.muted}>
									{humanizeCronExpression(job.expression)}
									{job.timezone ? ` · ${job.timezone}` : ''}
									{' · '}Runs: {job.runCount}
									{' · '}Failures: {job.failureCount}
									{' · '}Last: {formatTime(job.lastRunAt)}
									{' · '}Next: {formatTime(job.nextRunAt)}
								</Text>

								{job.lastSummary !== null && job.lastSummary !== '' && (
									<Text color={C.muted}>Result: {short(job.lastSummary, 100)}</Text>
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
