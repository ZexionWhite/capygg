import { randomUUID } from 'node:crypto';
import { getRedisConnection } from '../redis.js';

const RIOT_SLOT_KEY = 'capygg:riot:active';
const MAX_ACTIVE_REQUESTS = 2;
const MAX_ACTIVE_CRON_JOBS = 2;
const SLOT_LEASE_MS = 60_000;
const SLOT_REFRESH_MS = 20_000;

const acquireScript = `
	local now = tonumber(ARGV[1])
	local blockedFor = redis.call('PTTL', KEYS[2])
	if blockedFor > 0 then return -blockedFor end
	redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', now)
	if redis.call('ZCARD', KEYS[1]) >= tonumber(ARGV[3]) then return 0 end
	redis.call('ZADD', KEYS[1], tonumber(ARGV[2]), ARGV[4])
	redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[5]))
	return 1
`;

const refreshScript = `
	if redis.call('ZSCORE', KEYS[1], ARGV[1]) == false then return 0 end
	local now = tonumber(ARGV[2])
	redis.call('ZADD', KEYS[1], now + tonumber(ARGV[3]), ARGV[1])
	redis.call('PEXPIRE', KEYS[1], tonumber(ARGV[3]) * 2)
	return 1
`;

const releaseScript = `
	local removed = redis.call('ZREM', KEYS[1], ARGV[1])
	if redis.call('ZCARD', KEYS[1]) == 0 then redis.call('DEL', KEYS[1]) end
	return removed
`;

const blockHostScript = `
	local remaining = redis.call('PTTL', KEYS[1])
	local requested = tonumber(ARGV[1])
	if remaining < requested then
		redis.call('SET', KEYS[1], '1', 'PX', requested)
		return requested
	end
	return remaining
`;

const countActiveSlotsScript = `
	redis.call('ZREMRANGEBYSCORE', KEYS[1], '-inf', tonumber(ARGV[1]))
	return redis.call('ZCARD', KEYS[1])
`;

function wait(ms: number): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function blockRiotHost(host: string, durationMs: number): Promise<void> {
	if (durationMs <= 0) return;
	await getRedisConnection().eval(blockHostScript, 1, `capygg:riot:blocked:${host}`, durationMs);
}

async function withDistributedSlot<T>(
	slotKey: string,
	maxActive: number,
	blockedKey: string,
	task: () => Promise<T>
): Promise<T> {
	const redis = getRedisConnection();
	const token = `${process.pid}:${randomUUID()}`;

	while (true) {
		const now = Date.now();
		const acquired = Number(await redis.eval(
			acquireScript,
			2,
			slotKey,
			blockedKey,
			now,
			now + SLOT_LEASE_MS,
			maxActive,
			token,
			SLOT_LEASE_MS * 2
		));
		if (acquired === 1) break;
		await wait(acquired < 0 ? Math.min(500, -acquired) : 100);
	}

	let refreshFailure: unknown;
	let refreshing = false;
	let refreshPromise: Promise<void> = Promise.resolve();
	const refreshTimer = setInterval(() => {
		if (refreshing) return;
		refreshing = true;
		refreshPromise = redis.eval(refreshScript, 1, slotKey, token, Date.now(), SLOT_LEASE_MS)
			.then((result: unknown) => {
				if (Number(result) !== 1) refreshFailure = new Error('The distributed slot expired.');
			})
			.catch((error: unknown) => {
				refreshFailure = error;
			})
			.finally(() => {
				refreshing = false;
			});
	}, SLOT_REFRESH_MS);
	refreshTimer.unref();

	const outcome = await Promise.resolve().then(task).then(
		(value) => ({ success: true as const, value }),
		(error: unknown) => ({ success: false as const, error })
	);

	clearInterval(refreshTimer);
	await refreshPromise;
	let releaseFailure: unknown;
	try {
		const released = Number(await redis.eval(releaseScript, 1, slotKey, token));
		if (released !== 1) throw new Error('The distributed slot was lost before release.');
		if (refreshFailure) throw new Error('Could not renew the distributed slot.', { cause: refreshFailure });
	} catch (error) {
		releaseFailure = error;
	}

	if (!outcome.success && releaseFailure) {
		throw new AggregateError([outcome.error, releaseFailure], 'Task and distributed slot cleanup both failed.');
	}
	if (releaseFailure) throw releaseFailure;
	if (!outcome.success) throw outcome.error;
	return outcome.value;
}

export function withDistributedRiotSlot<T>(host: string, task: () => Promise<T>): Promise<T> {
	return withDistributedSlot(RIOT_SLOT_KEY, MAX_ACTIVE_REQUESTS, `capygg:riot:blocked:${host}`, task);
}

export function withDistributedCronSlot<T>(task: () => Promise<T>): Promise<T> {
	return withDistributedSlot('capygg:cron:active', MAX_ACTIVE_CRON_JOBS, 'capygg:cron:no-block', task);
}

export async function getDistributedRiotActiveCount(): Promise<number> {
	return Number(await getRedisConnection().eval(countActiveSlotsScript, 1, RIOT_SLOT_KEY, Date.now()));
}
