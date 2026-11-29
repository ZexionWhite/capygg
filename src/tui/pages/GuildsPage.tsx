import { Box, Text } from 'ink';
import type { GuildRow } from '../data.js';
import { short, windowStart } from '../format.js';
import { Panel } from '../components/Panel.js';
import { C } from '../theme.js';

interface GuildsPageProps {
	visibleGuilds: GuildRow[];
	selectedIndex: number;
	maxListRows: number;
}

export function GuildsPage({ visibleGuilds, selectedIndex, maxListRows }: GuildsPageProps) {
	return (
		<Panel title={`Discord guilds · ${visibleGuilds.length}`}>
			<Box flexDirection="row" marginBottom={1}>
				<Text color={C.muted}>↑↓ select · F fetch exact member cache · / search</Text>
			</Box>

			<Box flexDirection="row">
				<Text color={C.cyan} bold>
					{'SERVER'.padEnd(30)}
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
							<Text color={index === selectedIndex ? C.cyan : C.text}>{short(guild.name, 28).padEnd(30)}</Text>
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
				<Text color={C.muted}>
					* Verified count uses the currently cached members until you press F. Requires the GuildMembers intent and access.
				</Text>
			</Box>
		</Panel>
	);
}
