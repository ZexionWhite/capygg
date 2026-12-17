import { z } from 'zod';

/**
 * Centralized environment configuration with validation.
 * Fails fast at startup if required vars are missing or invalid.
 */
export const configSchema = z.object({
	// Required
	RIOT_API_KEY: z.string().min(1, 'RIOT_API_KEY is required'),
	DISCORD_TOKEN: z.string().min(1, 'DISCORD_TOKEN is required'),

	// Optional (needed for OAuth/invite URLs, but not for basic bot operation)
	DISCORD_CLIENT_ID: z.string().optional(),

	// Optional with defaults
	NODE_ENV: z.enum(['development', 'production']).default('development'),
	LOG_LEVEL: z.enum(['trace', 'debug', 'info', 'warn', 'error', 'fatal', 'none']).default('info'),
	PORT: z.coerce.number().int().positive().default(3000),

	// Database (SQLite file path)
	DATABASE_URL: z.string().default('file:./data.db'),

	// Feature flags
	ENABLE_TUI: z.coerce.boolean().default(false),
});

export type Config = z.infer<typeof configSchema>;

let parsedConfig: Config | null = null;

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