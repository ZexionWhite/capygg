import { Box, Text } from 'ink';
import { getBotClient } from '../../lib/bot.js';
import type { AccountRow } from '../data.js';
import { fitColumn, short, windowStart, type AccountColumnWidths } from '../format.js';
import { Panel } from '../components/Panel.js';
import { C } from '../theme.js';

interface AccountsPageProps {
	usersOnly?: boolean;
	visibleAccounts: AccountRow[];
	accountColumnWidths: AccountColumnWidths;
	selectedIndex: number;
	maxListRows: number;
	contentWidth: number;
	accountDetail?: AccountRow | null;
	accountAction?: 'unlink' | 'forceSync' | 'forceRoles' | 'forceMastery' | 'deleteData' | null;
}

function DetailRow({ label, value, width }: { label: string; value: string; width: number }) {
	return (
		<Box flexDirection="row" marginBottom={0}>
			<Text color={C.muted}>{label.padEnd(18)}</Text>
			<Text color={C.text}>{short(value, Math.max(1, width - 18))}</Text>
		</Box>
	);
}

export function AccountsPage({ 
	usersOnly = false, 
	visibleAccounts, 
	accountColumnWidths, 
	selectedIndex, 
	maxListRows,
	contentWidth,
	accountDetail,
	accountAction
}: AccountsPageProps) {
	// If an account is selected for detail view, show detail panel
	if (accountDetail) {
		const riotIdStr = accountDetail.gameName + '#' + accountDetail.tagLine;
		const detailWidth = Math.max(20, contentWidth - 4);

		return (
			<Panel title={short(usersOnly ? 'Discord User Detail · ' + riotIdStr : 'LoL Account Detail · ' + riotIdStr, detailWidth)}>
				<Box marginBottom={1} flexDirection="row">
					<Text color={C.cyan} bold>ACCOUNT DETAIL</Text>
					{accountAction && <Text color={C.cyan} bold> [' + accountAction.toUpperCase() + '] </Text>}
				</Box>

				<Box flexDirection="column">
					<DetailRow label="Discord ID:" value={accountDetail.discordId} width={detailWidth} />
					<DetailRow label="Riot ID:" value={riotIdStr} width={detailWidth} />
					<DetailRow label="PUUID:" value={accountDetail.puuid} width={detailWidth} />
					<DetailRow label="Region:" value={accountDetail.region} width={detailWidth} />
					<DetailRow label="Linked At:" value={accountDetail.linkedAt.toISOString().split('T')[0]} width={detailWidth} />
					<DetailRow label="Solo Rank:" value={accountDetail.soloRank} width={detailWidth} />
					<DetailRow label="Flex Rank:" value={accountDetail.flexRank} width={detailWidth} />
					<DetailRow label="Summoner Level:" value={accountDetail.level?.toString() ?? '\u2014'} width={detailWidth} />
					<DetailRow label="Total Matches:" value={accountDetail.matchCount.toLocaleString('en-US')} width={detailWidth} />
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
					<Text color={C.muted}>{short('Press key to execute action, Esc to return to list.', detailWidth)}</Text>
				</Box>
			</Panel>
		);
	}

	// Normal list view
	const client = getBotClient();
	const columns = accountColumnWidths;

	return (
		<Panel title={short(usersOnly ? 'Discord users · ' + visibleAccounts.length : 'LoL accounts · ' + visibleAccounts.length, Math.max(20, contentWidth - 4))}>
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
					{short(usersOnly
						? 'The current schema has no standalone User model; this view lists Discord IDs with a linked RiotAccount.'
						: 'RiotAccount.discordId is required and unique, so orphaned/unlinked tracked accounts cannot currently exist in this schema.', Math.max(1, contentWidth - 4))}
				</Text>
			</Box>
		</Panel>
	);
}