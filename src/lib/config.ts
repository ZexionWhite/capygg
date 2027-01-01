import { z } from 'zod';

const databaseUrl = z.string().url().refine((value) => {
	return /^postgres(?:ql)?:\/\//i.test(value);
}, 'DATABASE_URL must be a PostgreSQL connection URL');

const redisUrl = z.string().url().refine((value) => {
	return /^rediss?:\/\//i.test(value);
}, 'REDIS_URL must be a Redis connection URL');

const commonConfigSchema = z.object({
	RIOT_API_KEY: z.string().min(1, 'RIOT_API_KEY is required'),
	DATABASE_URL: databaseUrl,
	REDIS_URL: redisUrl,
	NODE_ENV: z.enum(['development', 'production']).default('development'),
	LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'none']).default('info'),
});

export const configSchema = commonConfigSchema.extend({
	DISCORD_TOKEN: z.string().min(1, 'DISCORD_TOKEN is required'),
	DISCORD_CLIENT_ID: z.string().optional(),
	PORT: z.coerce.number().int().positive().default(3000),

	ENABLE_TUI: z.coerce.boolean().default(false),
});

export type Config = z.infer<typeof configSchema>;
export type WorkerConfig = z.infer<typeof commonConfigSchema>;

let parsedConfig: Config | null = null;
let parsedWorkerConfig: WorkerConfig | null = null;

export function getConfig(): Config {
	if (!parsedConfig) {
		const result = configSchema.safeParse(process.env);
		if (!result.success) {
			const issues = result.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`).join('\n');
			throw new Error(`Invalid configuration:\n${issues}`);
		}
		parsedConfig = result.data;
	}
	return parsedConfig;
}

/**
 * Call at startup to validate config and fail fast.
 * Returns the parsed config for convenience.
 */
export function validateConfig(): Config {
	return getConfig();
}

export function validateWorkerConfig(): WorkerConfig {
	if (!parsedWorkerConfig) {
		const result = commonConfigSchema.safeParse(process.env);
		if (!result.success) {
			const issues = result.error.issues.map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`).join('\n');
			throw new Error(`Invalid worker configuration:\n${issues}`);
		}
		parsedWorkerConfig = result.data;
	}
	return parsedWorkerConfig;
}