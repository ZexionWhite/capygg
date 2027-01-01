import os from 'node:os';
import { prisma } from '../lib/prisma.js';
import { getRedisConnection } from '../lib/redis.js';
import { riotRequestQueue } from '../lib/riot/request-queue.js';
import { telemetry } from '../lib/telemetry.js';
import { getBotClient } from '../lib/bot.js';

export interface ConnectionCheck {
	state: 'checking' | 'connecting' | 'connected' | 'disconnected';
	latencyMs: number | null;
}

export interface InfrastructureStatus {
	database: ConnectionCheck;
	redis: ConnectionCheck;
	checkedAt: number;
}

export interface OverviewData {
	accounts: number;
	guilds: number;
	pendingVerifications: number;
	matches: number;
	participants: number;
	commands: number;
	ping: number;
	queue: ReturnType<typeof riotRequestQueue.getSnapshot>;
	memoryMb: number;
	totalMemoryMb: number;
	cpuPercent: number | null;
	uptimeSeconds: number;
}

export interface AccountRow {
	puuid: string;
	discordId: string;
	gameName: string;
	tagLine: string;
	region: string;
	linkedAt: Date;
	soloRank: string;
	flexRank: string;
	level: number | null;
	matchCount: number;
}

export interface GuildRow {
	id: string;
	name: string;
	memberCount: number;
	cachedMembers: number;
	verifiedCount: number;
	verifiedIsExact: boolean;
	configured: boolean;
}

let previousCpuSample: { idle: number; total: number } | null = null;

async function measureConnection(check: () => Promise<unknown>): Promise<ConnectionCheck> {
	const startedAt = Date.now();
	let timeout: NodeJS.Timeout | undefined;

	try {
		await Promise.race([
			check(),
			new Promise<never>((_resolve, reject) => {
				timeout = setTimeout(() => reject(new Error('Connection check timed out.')), 2_500);
			})
		]);
		return { state: 'connected', latencyMs: Date.now() - startedAt };
	} catch {
		return { state: 'disconnected', latencyMs: null };
	} finally {
		if (timeout) clearTimeout(timeout);
	}
}

export async function loadInfrastructureStatus(): Promise<InfrastructureStatus> {
	const [database, redis] = await Promise.all([
		measureConnection(() => prisma.execute(prisma.raw.sql`SELECT 1`.affectedCount().build())),
		(async (): Promise<ConnectionCheck> => {
			try {
				const connection = getRedisConnection();
				if (connection.status !== 'ready') {
					const connecting = connection.status === 'connecting' || connection.status === 'connect' || connection.status === 'wait';
					return { state: connecting ? 'connecting' : 'disconnected', latencyMs: null };
				}
				return await measureConnection(async () => {
					if ((await connection.ping()) !== 'PONG') throw new Error('Redis did not return PONG.');
				});
			} catch {
				return { state: 'disconnected', latencyMs: null };
			}
		})()
	]);

	return { database, redis, checkedAt: Date.now() };
}

function sampleCpuUsage(): number | null {
	const cpus = os.cpus();
	if (!cpus.length) return null;
	const sample = cpus.reduce((total, cpu) => {
		const times = cpu.times;
		return { idle: total.idle + times.idle, total: total.total + times.user + times.nice + times.sys + times.idle + times.irq };
	}, { idle: 0, total: 0 });
	const previous = previousCpuSample;
	previousCpuSample = sample;
	if (!previous) return null;
	const totalDelta = sample.total - previous.total;
	const idleDelta = sample.idle - previous.idle;
	if (totalDelta <= 0) return null;
	return Number((100 * (1 - idleDelta / totalDelta)).toFixed(1));
}

export async function loadOverview(): Promise<OverviewData> {
	const client = getBotClient();
	const [accounts, pendingVerifications, matches, participants] = await Promise.all([
		prisma.orm.public.RiotAccount.aggregate((aggregate) => ({ count: aggregate.count() })),
		prisma.orm.public.VerificationChallenge.aggregate((aggregate) => ({ count: aggregate.count() })),
		prisma.orm.public.MatchRecord.aggregate((aggregate) => ({ count: aggregate.count() })),
		prisma.orm.public.MatchParticipant.aggregate((aggregate) => ({ count: aggregate.count() }))
	]);
	const memory = process.memoryUsage();
	return {
		accounts: accounts.count,
		guilds: client?.guilds.cache.size ?? 0,
		pendingVerifications: pendingVerifications.count,
		matches: matches.count,
		participants: participants.count,
		commands: telemetry.getCommandCount(),
		ping: client?.ws.ping ?? -1,
		queue: riotRequestQueue.getSnapshot(),
		memoryMb: Math.round(memory.rss / 1024 / 1024),
		totalMemoryMb: Math.round(os.totalmem() / 1024 / 1024),
		cpuPercent: sampleCpuUsage(),
		uptimeSeconds: Math.floor(process.uptime())
	};
}

export async function loadAccounts(): Promise<AccountRow[]> {
	const accounts = await prisma.orm.public.RiotAccount.orderBy((account) => account.linkedAt.desc()).all();

	if (!accounts.length) return [];

	const puuids = accounts.map((account) => account.puuid);

	const [snapshots, matchCounts] = await Promise.all([
		prisma.orm.public.RankSnapshot
			.where((snapshot) => snapshot.puuid.in(puuids))
			.orderBy((snapshot) => snapshot.createdAt.desc())
			.all(),
		prisma.orm.public.MatchParticipant
			.where((participant) => participant.puuid.in(puuids))
			.groupBy('puuid')
			.aggregate((aggregate) => ({ count: aggregate.count() }))
	]);

	const latest = new Map<string, { SOLO?: string; FLEX?: string }>();

	for (const snapshot of snapshots) {
		const entry = latest.get(snapshot.puuid) ?? {};

		if (snapshot.queue === 'RANKED_SOLO_5x5' && !entry.SOLO) {
			entry.SOLO = `${snapshot.tier} ${snapshot.division} · ${snapshot.lp} LP`;
		}

		if (snapshot.queue === 'RANKED_FLEX_SR' && !entry.FLEX) {
			entry.FLEX = `${snapshot.tier} ${snapshot.division} · ${snapshot.lp} LP`;
		}

		latest.set(snapshot.puuid, entry);
	}

	const matchesByPuuid = new Map(
		matchCounts.map((entry) => [entry.puuid, entry.count])
	);

	return accounts.map((account) => ({
		puuid: account.puuid,
		discordId: account.discordId,
		gameName: account.gameName,
		tagLine: account.tagLine,
		region: account.region,
		linkedAt: account.linkedAt,
		soloRank: latest.get(account.puuid)?.SOLO ?? 'Unranked',
		flexRank: latest.get(account.puuid)?.FLEX ?? 'Unranked',
		level: account.summonerLevel,
		matchCount: matchesByPuuid.get(account.puuid) ?? 0
	}));
}

export async function loadGuilds(): Promise<GuildRow[]> {
	const client = getBotClient();
	if (!client) return [];
	const [verifiedAccounts, configuredGuilds] = await Promise.all([
		prisma.orm.public.RiotAccount.select('discordId').all(),
		prisma.orm.public.Guild.select('id').all()
	]);
	const verifiedIds = new Set(verifiedAccounts.map((account) => account.discordId));
	const configuredIds = new Set(configuredGuilds.map((guild) => guild.id));
	return [...client.guilds.cache.values()].map((guild) => ({
		id: guild.id,
		name: guild.name,
		memberCount: guild.memberCount,
		cachedMembers: guild.members.cache.size,
		verifiedCount: guild.members.cache.filter((member) => verifiedIds.has(member.id)).size,
		verifiedIsExact: guild.members.cache.size >= guild.memberCount,
		configured: configuredIds.has(guild.id)
	})).sort((a, b) => a.name.localeCompare(b.name));
}

export async function fetchGuildMemberStats(guildId: string): Promise<GuildRow | null> {
	const client = getBotClient();
	const guild = client?.guilds.cache.get(guildId);
	if (!guild) return null;
	await guild.members.fetch();
	const verifiedAccounts = await prisma.orm.public.RiotAccount.select('discordId').all();
	const verifiedIds = new Set(verifiedAccounts.map((account) => account.discordId));
	const configured = await prisma.orm.public.Guild.select('id').first({ id: guildId });
	return {
		id: guild.id,
		name: guild.name,
		memberCount: guild.memberCount,
		cachedMembers: guild.members.cache.size,
		verifiedCount: guild.members.cache.filter((member) => verifiedIds.has(member.id)).size,
		verifiedIsExact: guild.members.cache.size >= guild.memberCount,
		configured: Boolean(configured)
	};
}

export async function loadDatabaseStats(): Promise<Record<string, number>> {
	const [accounts, ranks, matches, participants, challenges, guilds, masteries, reports] = await Promise.all([
		prisma.orm.public.RiotAccount.aggregate((aggregate) => ({ count: aggregate.count() })),
		prisma.orm.public.RankSnapshot.aggregate((aggregate) => ({ count: aggregate.count() })),
		prisma.orm.public.MatchRecord.aggregate((aggregate) => ({ count: aggregate.count() })),
		prisma.orm.public.MatchParticipant.aggregate((aggregate) => ({ count: aggregate.count() })),
		prisma.orm.public.VerificationChallenge.aggregate((aggregate) => ({ count: aggregate.count() })),
		prisma.orm.public.Guild.aggregate((aggregate) => ({ count: aggregate.count() })),
		prisma.orm.public.ChampionMastery.aggregate((aggregate) => ({ count: aggregate.count() })),
		prisma.orm.public.ErrorReport.aggregate((aggregate) => ({ count: aggregate.count() }))
	]);
	return {
		accounts: accounts.count,
		ranks: ranks.count,
		matches: matches.count,
		participants: participants.count,
		challenges: challenges.count,
		guilds: guilds.count,
		masteries: masteries.count,
		reports: reports.count
	};
}

export function getRuntimeSettings(): Array<{ name: string; value: string }> {
	const keys = ['NODE_ENV', 'LOG_LEVEL', 'RIOT_API_KEY', 'DISCORD_TOKEN', 'DATABASE_URL'];
	return keys.map((name) => ({
		name,
		value: name.endsWith('_KEY') || name.endsWith('_TOKEN') || name === 'DATABASE_URL'
			? (process.env[name] ? 'Configured · value hidden' : 'Not configured')
			: (process.env[name] ?? 'Default')
	}));
}

export function formatDuration(seconds: number): string {
	const hours = Math.floor(seconds / 3600);
	const minutes = Math.floor((seconds % 3600) / 60);
	const remaining = seconds % 60;
	if (hours) return `${hours}h ${minutes}m`;
	if (minutes) return `${minutes}m ${remaining}s`;
	return `${remaining}s`;
}

export function formatTime(timestamp: number | null): string {
	if (!timestamp) return '—';
	return new Date(timestamp).toLocaleTimeString('en-GB', { hour12: false });
}


export function getMetricsSnapshot() {
	return telemetry.getApiMetrics();
}
