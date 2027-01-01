/**
 * Structured log events — single source of truth for all observability.
 * Replaces ad-hoc logger calls with typed, queryable events.
 */

export type LogFilter = 'all' | 'info' | 'warn' | 'error' | 'debug' | 'trace' | 'fatal';
export type AppLogLevel = Exclude<LogFilter, 'all'>;

export type LogEvent =
  | { type: 'APP_LOG'; timestamp: number; level: AppLogLevel; scope: string; message: string }

  // User commands
  | { type: 'COMMAND'; timestamp: number; userId: string; guildId: string | null; command: string; subcommand?: string; args: Record<string, unknown>; durationMs: number; success: boolean; error?: string }

  // Role changes
  | { type: 'ROLE_CHANGE'; timestamp: number; userId: string; guildId: string; roleKey: string; action: 'ADD' | 'REMOVE'; reason: string; triggeredBy: 'AUTO' | 'MANUAL' | 'VERIFICATION' }

  // ELO sync
  | { type: 'ELO_SYNC'; timestamp: number; puuid: string; guildId: string; gameName: string; tagLine: string; fromTier: string; toTier: string; lp?: number; lpDelta?: number }

  // API batch summaries (not individual requests)
  | { type: 'API_BATCH'; timestamp: number; provider: 'riot' | 'discord' | 'ddragon' | 'communitydragon'; requests: number; ok: number; rateLimited: number; errors: number; avgLatencyMs: number; p95LatencyMs: number; endpoints: string[] }

  // Cron jobs
  | { type: 'CRON_TICK'; timestamp: number; name: string; durationMs: number; status: 'ok' | 'error' | 'partial'; summary: string; details?: Record<string, unknown> }

  // Verification flow
  | { type: 'VERIFICATION'; timestamp: number; userId: string; guildId: string; step: 'START' | 'ICON_CHECK' | 'SUCCESS' | 'FAIL' | 'EXPIRED'; detail: string; puuid?: string }

  // LFG / Duo actions
  | { type: 'LFG_ACTION'; timestamp: number; userId: string; guildId: string; action: 'JOIN' | 'LEAVE' | 'CLOSE' | 'DUO_MATCH'; postId: number; postKind: 'LFG' | 'DUO'; queue: string }

  // Errors
  | { type: 'ERROR'; timestamp: number; scope: string; message: string; stack?: string; context?: Record<string, unknown>; userId?: string; guildId?: string };

// Type guards for narrowing
export function isCommandEvent(e: LogEvent): e is Extract<LogEvent, { type: 'COMMAND' }> { return e.type === 'COMMAND'; }
export function isRoleChangeEvent(e: LogEvent): e is Extract<LogEvent, { type: 'ROLE_CHANGE' }> { return e.type === 'ROLE_CHANGE'; }
export function isEloSyncEvent(e: LogEvent): e is Extract<LogEvent, { type: 'ELO_SYNC' }> { return e.type === 'ELO_SYNC'; }
export function isApiBatchEvent(e: LogEvent): e is Extract<LogEvent, { type: 'API_BATCH' }> { return e.type === 'API_BATCH'; }
export function isCronTickEvent(e: LogEvent): e is Extract<LogEvent, { type: 'CRON_TICK' }> { return e.type === 'CRON_TICK'; }
export function isVerificationEvent(e: LogEvent): e is Extract<LogEvent, { type: 'VERIFICATION' }> { return e.type === 'VERIFICATION'; }
export function isLfgActionEvent(e: LogEvent): e is Extract<LogEvent, { type: 'LFG_ACTION' }> { return e.type === 'LFG_ACTION'; }
export function isErrorEvent(e: LogEvent): e is Extract<LogEvent, { type: 'ERROR' }> { return e.type === 'ERROR'; }

/** Human-readable label for each event type (for TUI display). */
export const EVENT_TYPE_LABELS: Record<LogEvent['type'], string> = {
  APP_LOG: 'APP',
  COMMAND: 'COMMAND',
  ROLE_CHANGE: 'ROLE',
  ELO_SYNC: 'ELO',
  API_BATCH: 'API',
  CRON_TICK: 'CRON',
  VERIFICATION: 'VERIFY',
  LFG_ACTION: 'LFG',
  ERROR: 'ERROR',
};

/** Color per event type (for TUI). */
export const EVENT_TYPE_COLORS: Record<LogEvent['type'], string> = {
  APP_LOG: '#8b91a8',
  COMMAND: '#5fe39a',
  ROLE_CHANGE: '#f3b94d',
  ELO_SYNC: '#62cf81',
  API_BATCH: '#8b91a8',
  CRON_TICK: '#a3a9c0',
  VERIFICATION: '#e25f6b',
  LFG_ACTION: '#55b9dc',
  ERROR: '#e25f6b',
};

/** Short summary for list view. */
export function eventSummary(e: LogEvent): string {
  switch (e.type) {
    case 'APP_LOG':
      return `[${e.scope}] ${e.message}`;
    case 'COMMAND':
      return `/${e.command}${e.subcommand ? ` ${e.subcommand}` : ''} ${e.durationMs}ms ${e.success ? '✓' : '✗'}${e.error ? ` (${e.error})` : ''}`;
    case 'ROLE_CHANGE':
      return `${e.action === 'ADD' ? '+' : '-'}${e.roleKey} (${e.triggeredBy}) — ${e.reason}`;
    case 'ELO_SYNC':
      return `${e.fromTier} → ${e.toTier}${e.lpDelta !== undefined ? ` (${e.lpDelta > 0 ? '+' : ''}${e.lpDelta}LP)` : ''}`;
    case 'API_BATCH':
      return `${e.provider} · ${e.requests} req · ${e.ok} ok · ${e.rateLimited} rl · ${e.errors} err · ${e.avgLatencyMs}ms avg`;
    case 'CRON_TICK':
      return `${e.name} · ${e.durationMs}ms · ${e.status} · ${e.summary}`;
    case 'VERIFICATION':
      return `${e.step} — ${e.detail}`;
    case 'LFG_ACTION':
      return `${e.action} post#${e.postId} (${e.postKind}/${e.queue})`;
    case 'ERROR':
      return `[${e.scope}] ${e.message}`;
  }
}

/** Detailed lines for expanded view. */
export function eventDetails(e: LogEvent): string[] {
  const lines = [
    `Type: ${e.type}`,
    `Time: ${new Date(e.timestamp).toISOString()}`,
  ];

  if ('userId' in e) lines.push(`User: ${e.userId}`);
  if ('guildId' in e && e.guildId) lines.push(`Guild: ${e.guildId}`);
  if ('puuid' in e && e.puuid) lines.push(`PUUID: ${e.puuid}`);

  switch (e.type) {
    case 'APP_LOG':
      lines.push(`Level: ${e.level}`);
      lines.push(`Scope: ${e.scope}`);
      lines.push(`Message: ${e.message}`);
      break;
    case 'COMMAND':
      lines.push(`Command: /${e.command}${e.subcommand ? ` ${e.subcommand}` : ''}`);
      lines.push(`Args: ${JSON.stringify(e.args)}`);
      lines.push(`Duration: ${e.durationMs}ms`);
      lines.push(`Success: ${e.success}`);
      if (e.error) lines.push(`Error: ${e.error}`);
      break;
    case 'ROLE_CHANGE':
      lines.push(`Role: ${e.roleKey}`);
      lines.push(`Action: ${e.action}`);
      lines.push(`Reason: ${e.reason}`);
      lines.push(`Triggered by: ${e.triggeredBy}`);
      break;
    case 'ELO_SYNC':
      lines.push(`From: ${e.fromTier}`);
      lines.push(`To: ${e.toTier}`);
      if (e.lp !== undefined) lines.push(`LP: ${e.lp}`);
      if (e.lpDelta !== undefined) lines.push(`LP Delta: ${e.lpDelta > 0 ? '+' : ''}${e.lpDelta}`);
      break;
    case 'API_BATCH':
      lines.push(`Provider: ${e.provider}`);
      lines.push(`Requests: ${e.requests}`);
      lines.push(`OK: ${e.ok} | Rate Limited: ${e.rateLimited} | Errors: ${e.errors}`);
      lines.push(`Avg Latency: ${e.avgLatencyMs}ms | P95: ${e.p95LatencyMs}ms`);
      lines.push(`Endpoints: ${e.endpoints.join(', ')}`);
      break;
    case 'CRON_TICK':
      lines.push(`Job: ${e.name}`);
      lines.push(`Duration: ${e.durationMs}ms`);
      lines.push(`Status: ${e.status}`);
      lines.push(`Summary: ${e.summary}`);
      if (e.details) lines.push(`Details: ${JSON.stringify(e.details, null, 2)}`);
      break;
    case 'VERIFICATION':
      lines.push(`Step: ${e.step}`);
      lines.push(`Detail: ${e.detail}`);
      if (e.puuid) lines.push(`PUUID: ${e.puuid}`);
      break;
    case 'LFG_ACTION':
      lines.push(`Action: ${e.action}`);
      lines.push(`Post: #${e.postId} (${e.postKind}/${e.queue})`);
      break;
    case 'ERROR':
      lines.push(`Scope: ${e.scope}`);
      lines.push(`Message: ${e.message}`);
      if (e.stack) lines.push(`Stack: ${e.stack}`);
      if (e.context) lines.push(`Context: ${JSON.stringify(e.context, null, 2)}`);
      break;
  }

  return lines;
}

export function eventLogLevel(e: LogEvent): AppLogLevel {
  switch (e.type) {
    case 'APP_LOG':
      return e.level;
    case 'ERROR':
      return 'error';
    case 'CRON_TICK':
      return e.status === 'error' ? 'error' : e.status === 'partial' ? 'warn' : 'info';
    case 'API_BATCH':
      return e.errors > 0 ? 'error' : e.rateLimited > 0 ? 'warn' : 'info';
    case 'COMMAND':
      return e.success ? 'info' : 'error';
    default:
      return 'info';
  }
}