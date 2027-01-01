import { Box, Text } from 'ink';
import type { CronJobSnapshot } from '../../lib/scheduler.js';
import { getCronPresentation } from '../cron-presentation.js';
import { fitColumn, short } from '../format.js';
import { getNavigationRows, type Page } from '../navigation.js';
import { C } from '../theme.js';
import { Panel } from './Panel.js';

interface SidebarProps {
	crons: CronJobSnapshot[];
	page: Page;
	sidebarWidth: number;
}

export function Sidebar({ crons, page, sidebarWidth }: SidebarProps) {
	const visibleSidebarCrons = [...crons].sort((a, b) => Number(b.running) - Number(a.running)).slice(0, 3);
	const navColumnWidth = Math.floor((sidebarWidth - 4) / 2);
	const navRows = getNavigationRows();

	return (
		<Box width={sidebarWidth} flexShrink={0} flexDirection="column" marginLeft={1}>
			<Panel title={`CRONS · ${crons.length}`} flexGrow={0}>
				{visibleSidebarCrons.map((job) => {
					const presentation = getCronPresentation(job.name);

					return (
						<Box key={job.name} flexDirection="row" justifyContent="space-between">
							<Text color={C.text}>{short(presentation.title, Math.max(8, sidebarWidth - 12))}</Text>

							<Text color={job.running ? C.yellow : job.lastStatus === 'failed' ? C.red : C.green}>
								{job.running ? 'RUN' : job.lastStatus === 'failed' ? 'ERR' : 'OK'}
							</Text>
						</Box>
					);
				})}

				{crons.length === 0 && <Text color={C.muted}>Waiting for Discord…</Text>}

				<Text color={C.muted}>Press 7 for details.</Text>
			</Panel>

			<Panel title="Navigation" flexGrow={1}>
				{navRows.map((row, index) => (
					<Box key={index} flexDirection="row">
						{row.map((item) => {
							const selected = page === item.id;

							return (
								<Box key={item.id} width={navColumnWidth} flexShrink={0}>
									<Text
										color={selected ? C.bg : C.text}
										backgroundColor={selected ? C.cyan : undefined}
										bold={selected}
										wrap="truncate-end"
									>
										{fitColumn(` ${item.key} ${item.label}`, navColumnWidth)}
									</Text>
								</Box>
							);
						})}
					</Box>
				))}
			</Panel>
		</Box>
	);
}
