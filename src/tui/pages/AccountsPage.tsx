import { Box, Text } from 'ink';
import { getBotClient } from '../../lib/bot.js';
import type { AccountRow } from '../data.js';
import { fitColumn, windowStart, type AccountColumnWidths } from '../format.js';
import { Panel } from '../components/Panel.js';
import { C } from '../theme.js';

interface AccountsPageProps {
	usersOnly?: boolean;
	visibleAccounts: AccountRow[];
	accountColumnWidths: AccountColumnWidths;
	selectedIndex: number;
	maxListRows: number;
}

export function AccountsPage({ usersOnly = false, visibleAccounts, accountColumnWidths, selectedIndex, maxListRows }: AccountsPageProps) {
	const client = getBotClient();
	const columns = accountColumnWidths;

	return (
		<Panel title={usersOnly ? `Discord users · ${visibleAccounts.length}` : `LoL accounts · ${visibleAccounts.length}`}>
			<Box flexDirection="row" marginBottom={1}>
				<Text color={C.muted}>↑↓ select · / search · R refresh</Text>
			</Box>

			<Box flexDirection="row">
				<Text color={C.cyan} bold>
					{fitColumn(usersOnly ? 'DISCORD USER' : 'RIOT ID', columns.first)}
					{fitColumn(usersOnly ? 'RIOT ID' : 'DISCORD USER', columns.second)}
					{fitColumn('REGION', columns.region)}
					{fitColumn('SOLO RANK', columns.solo)}
					{fitColumn('LVL', columns.level)}
					{fitColumn('MATCHES', columns.matches)}
				</Text>
			</Box>

			{visibleAccounts
				.slice(
					windowStart(visibleAccounts.length, selectedIndex, maxListRows),
					windowStart(visibleAccounts.length, selectedIndex, maxListRows) + maxListRows
				)
				.map((account, offset) => {
					const index = windowStart(visibleAccounts.length, selectedIndex, maxListRows) + offset;

					const clientUser = client?.users.cache.get(account.discordId);

					const discordLabel = clientUser?.tag ?? account.discordId;
					const riotLabel = `${account.gameName}#${account.tagLine}`;

					const first = usersOnly ? discordLabel : riotLabel;
					const second = usersOnly ? riotLabel : discordLabel;

					return (
						<Box key={account.puuid} flexDirection="row">
							<Text color={index === selectedIndex ? C.cyan : C.text}>{fitColumn(first, columns.first)}</Text>
							<Text color={C.muted}>{fitColumn(second, columns.second)}</Text>
							<Text color={C.blue}>{fitColumn(account.region, columns.region)}</Text>
							<Text color={C.text}>{fitColumn(account.soloRank, columns.solo)}</Text>
							<Text color={C.muted}>{fitColumn(account.level ?? '—', columns.level)}</Text>
							<Text color={C.green}>{fitColumn(account.matchCount.toLocaleString('en-US'), columns.matches)}</Text>
						</Box>
					);
				})}

			{visibleAccounts.length === 0 && <Text color={C.muted}>No linked accounts found.</Text>}

			<Box marginTop={1}>
				<Text color={C.muted}>
					{usersOnly
						? 'The current schema has no standalone User model; this view lists Discord IDs with a linked RiotAccount.'
						: 'RiotAccount.discordId is required and unique, so orphaned/unlinked tracked accounts cannot currently exist in this schema.'}
				</Text>
			</Box>
		</Panel>
	);
}
