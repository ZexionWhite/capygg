import { Box, Text } from 'ink';
import type { GuildRow } from '../data.js';
import { fitColumn, short, windowStart } from '../format.js';
import { Panel } from '../components/Panel.js';
import { C } from '../theme.js';

interface GuildsPageProps {
	visibleGuilds: GuildRow[];
	selectedIndex: number;
	maxListRows: number;
	contentWidth: number;
}

export function GuildsPage({ visibleGuilds, selectedIndex, maxListRows, contentWidth }: GuildsPageProps) {
	const nameWidth = Math.max(12, contentWidth - 40);
	return (
		<Panel title={short(`Discord guilds · ${visibleGuilds.length}`, Math.max(20, contentWidth - 4))}>
			<Box flexDirection="row" marginBottom={1}>
				<Text color={C.muted}>{short('↑↓ select · F fetch exact member cache · / search', contentWidth - 4)}</Text>
			</Box>

			<Box flexDirection="row">
				<Text color={C.cyan} bold>
					{'SERVER'.padEnd(nameWidth)}
					{'MEMBERS'.padEnd(12)}
					{'VERIFIED'.padEnd(14)}
					{'CONFIG'.padEnd(10)}
				</Text>
			</Box>

			{visibleGuilds
				.slice(
					windowStart(visibleGuilds.length, selectedIndex, maxListRows),
					windowStart(visibleGuilds.length, selectedIndex, maxListRows) + maxListRows
				)
				.map((guild, offset) => {
					const index = windowStart(visibleGuilds.length, selectedIndex, maxListRows) + offset;

					return (
						<Box key={guild.id} flexDirection="row">
							<Text color={index === selectedIndex ? C.cyan : C.text}>{fitColumn(short(guild.name, nameWidth - 2), nameWidth)}</Text>
							<Text color={C.text}>{String(guild.memberCount).padEnd(12)}</Text>
							<Text color={guild.verifiedIsExact ? C.green : C.yellow}>
								{`${guild.verifiedCount}/${guild.memberCount}${guild.verifiedIsExact ? '' : '*'}`.padEnd(14)}
							</Text>
							<Text color={guild.configured ? C.green : C.muted}>{guild.configured ? 'SETUP' : '—'}</Text>
						</Box>
					);
				})}

			{visibleGuilds.length === 0 && <Text color={C.muted}>No guilds available (bot may still be connecting).</Text>}

			<Box marginTop={1}>
				<Text color={C.muted}>{short('* Verified count uses cached members until F refreshes them. Requires the GuildMembers intent and access.', contentWidth - 4)}</Text>
			</Box>
		</Panel>
	);
}
