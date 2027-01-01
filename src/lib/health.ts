import { container } from '@sapphire/framework';
import { riotClient } from './riot/client.js';
import { getBotClient } from './bot.js';
import { riotRequestQueue, riotRateLimiter } from './riot/request-queue.js';

export interface HealthCheckResult {
	ok: boolean;
	checks: Record<string, CheckResult>;
	timestamp: number;
	uptimeMs: number;
}

export interface CheckResult {
	ok: boolean;
	latencyMs?: number;
	details?: string;
	error?: string;
}

const startTime = Date.now();

async function checkDiscord(): Promise<CheckResult> {
	const client = getBotClient();
	if (!client) return { ok: false, error: 'Discord client not initialized' };
	if (!client.isReady()) return { ok: false, error: 'Discord client not ready' };
	return { ok: true, details: `Logged in as ${client.user?.tag ?? 'unknown'}` };
}

async function checkDatabase(): Promise<CheckResult> {
	const startedAt = Date.now();
	try {
		await container.prisma.execute(container.prisma.raw.sql`SELECT 1`.affectedCount().build());
		return { ok: true, latencyMs: Date.now() - startedAt };
	} catch (error) {
		return { ok: false, error: String(error), latencyMs: Date.now() - startedAt };
	}
}

async function checkRiotApi(): Promise<CheckResult> {
	const startedAt = Date.now();
	try {
		const ok = await riotClient.healthCheck();
		if (!ok) throw new Error('Health check failed');
		return { ok: true, latencyMs: Date.now() - startedAt };
	} catch (error) {
		return { ok: false, error: String(error), latencyMs: Date.now() - startedAt };
	}
}

async function checkRateLimiter(): Promise<CheckResult> {
	// Check if any region is currently blocked
	const limiter = riotRateLimiter;
	const blockedRegions: string[] = [];

	for (const region of ['americas', 'europe', 'asia', 'sea']) {
		const delay = limiter.getDelayMs(region, 'champion-mastery');
		if (delay > 0) blockedRegions.push(`${region} (${delay}ms)`);
	}

	if (blockedRegions.length > 0) {
		return { ok: true, details: `Rate limited: ${blockedRegions.join(', ')}` };
	}
	return { ok: true, details: 'All regions available' };
}

async function checkQueueHealth(): Promise<CheckResult> {
	const queue = riotRequestQueue.getSnapshot();
	const pending = queue.pending;
	const active = queue.active;

	if (pending > 100) {
		return { ok: false, error: `Queue backlog: ${pending} pending, ${active} active` };
	}
	return { ok: true, details: `${pending} pending, ${active} active` };
}

/**
 * Runs all health checks in parallel.
 * Use for /health endpoint, systemd watchdog, or Discord command.
 */
export async function runHealthChecks(): Promise<HealthCheckResult> {
	const [discord, database, riotApi, rateLimiter, queue] = await Promise.all([
		checkDiscord(),
		checkDatabase(),
		checkRiotApi(),
		checkRateLimiter(),
		checkQueueHealth(),
	]);

	const checks = {
		discord,
		database,
		riotApi,
		rateLimiter,
		queue,
	};

	const ok = Object.values(checks).every((check) => check.ok);

	return {
		ok,
		checks,
		timestamp: Date.now(),
		uptimeMs: Date.now() - startTime,
	};
}

/**
 * Quick liveness probe — only checks if the process is alive and Discord is connected.
 * Use for k8s livenessProbe or simple monitoring.
 */
export async function livenessCheck(): Promise<HealthCheckResult> {
	const discord = await checkDiscord();
	return {
		ok: discord.ok,
		checks: { discord },
		timestamp: Date.now(),
		uptimeMs: Date.now() - startTime,
	};
}

/**
 * Readiness probe — checks if the bot can serve traffic (DB + Riot API reachable).
 * Use for k8s readinessProbe or load balancer health checks.
 */
export async function readinessCheck(): Promise<HealthCheckResult> {
	const [discord, database, riotApi] = await Promise.all([
		checkDiscord(),
		checkDatabase(),
		checkRiotApi(),
	]);

	const checks = { discord, database, riotApi };
	const ok = Object.values(checks).every((check) => check.ok);

	return {
		ok,
		checks,
		timestamp: Date.now(),
		uptimeMs: Date.now() - startTime,
	};
}