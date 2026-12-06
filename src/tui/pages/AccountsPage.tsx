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
	accountDetail?: AccountRow | null;
	accountAction?: 'unlink' | 'forceSync' | 'forceRoles' | 'forceMastery' | 'deleteData' | null;
}

function DetailRow({ label, value }: { label: string; value: string }) {
	return (
		<Box flexDirection="row" marginBottom={0}>
			<Text color={C.muted}>{label.padEnd(18)}</Text>
			<Text color={C.text}>{value}</Text>
		</Box>
	);
}

export function AccountsPage({ 
	usersOnly = false, 
	visibleAccounts, 
	accountColumnWidths, 
	selectedIndex, 
	maxListRows,
	accountDetail,
	accountAction
}: AccountsPageProps) {
	// If an account is selected for detail view, show detail panel
	if (accountDetail) {
		const discordIdLabel = 'Discord ID:'.padEnd(18);
		const riotIdLabel = 'Riot ID:'.padEnd(18);
		const puuidLabel = 'PUUID:'.padEnd(18);
		const regionLabel = 'Region:'.padEnd(18);
		const linkedAtLabel = 'Linked At:'.padEnd(18);
		const soloRankLabel = 'Solo Rank:'.padEnd(18);
		const flexRankLabel = 'Flex Rank:'.padEnd(18);
		const levelLabel = 'Summoner Level:'.padEnd(18);
		const matchesLabel = 'Total Matches:'.padEnd(18);

		const riotIdStr = accountDetail.gameName + '#' + accountDetail.tagLine;

		return (
			<Panel title={usersOnly ? 'Discord User Detail · ' + riotIdStr : 'LoL Account Detail · ' + riotIdStr}>
				<Box marginBottom={1} flexDirection="row">
					<Text color={C.cyan} bold>ACCOUNT DETAIL</Text>
					{accountAction && <Text color={C.cyan} bold> [' + accountAction.toUpperCase() + '] </Text>}
				</Box>

				<Box flexDirection="column">
					<DetailRow label={discordIdLabel} value={accountDetail.discordId} />
					<DetailRow label={riotIdLabel} value={accountDetail.gameName + '#' + accountDetail.tagLine} />
					<DetailRow label={puuidLabel} value={accountDetail.puuid} />
					<DetailRow label={regionLabel} value={accountDetail.region} />
					<DetailRow label={linkedAtLabel} value={accountDetail.linkedAt.toISOString().split('T')[0]} />
					<DetailRow label={soloRankLabel} value={accountDetail.soloRank} />
					<DetailRow label={flexRankLabel} value={accountDetail.flexRank} />
					<DetailRow label={levelLabel} value={accountDetail.level?.toString() ?? '\u2014'} />
					<DetailRow label={matchesLabel} value={accountDetail.matchCount.toLocaleString('en-US')} />
				</Box>

				<Box marginTop={1} flexDirection="row">
					<Text color={C.muted}>Actions: </Text>
					<Text color={C.cyan}>U</Text><Text color={C.muted}> Unlink  </Text>
					<Text color={C.cyan}>S</Text><Text color={C.muted}> Force Sync  </Text>
					<Text color={C.cyan}>O</Text><Text color={C.muted}> Force Roles  </Text>
					<Text color={C.cyan}>M</Text><Text color={C.muted}> Force Mastery  </Text>
					<Text color={C.cyan}>D</Text><Text color={C.muted}> Delete Data  </Text>
					<Text color={C.muted}>Esc</Text><Text color={C.muted}> Back</Text>
				</Box>

				<Box marginTop={1}>
					<Text color={C.muted}>Press key to execute action, Esc to return to list.</Text>
				</Box>
			</Panel>
		);
	}

	// Normal list view
	const client = getBotClient();
	const columns = accountColumnWidths;

	return (
		<Panel title={usersOnly ? 'Discord users · ' + visibleAccounts.length : 'LoL accounts · ' + visibleAccounts.length}>
			<Box flexDirection="row" marginBottom={1}>
				<Text color={C.muted}>↑↓ select · Enter detail · / search · R refresh</Text>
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
					const riotLabel = account.gameName + '#' + account.tagLine;

					const first = usersOnly ? discordLabel : riotLabel;
					const second = usersOnly ? riotLabel : discordLabel;

					const isSelected = index === selectedIndex;

					return (
						<Box key={account.puuid} flexDirection="row">
							<Text color={isSelected ? C.cyan : C.text}>{fitColumn(first, columns.first)}</Text>
							<Text color={C.muted}>{fitColumn(second, columns.second)}</Text>
							<Text color={C.blue}>{fitColumn(account.region, columns.region)}</Text>
							<Text color={C.text}>{fitColumn(account.soloRank, columns.solo)}</Text>
							<Text color={C.muted}>{fitColumn(account.level ?? '\u2014', columns.level)}</Text>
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