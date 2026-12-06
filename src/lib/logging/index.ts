import { logStore } from './store.js';
import type { LogEvent } from './events.js';

/** Helper to create a COMMAND event. */
export function logCommand(event: Omit<Extract<LogEvent, { type: 'COMMAND' }>, 'type' | 'timestamp'>): void {
  logStore.push({ ...event, type: 'COMMAND', timestamp: Date.now() });
}

/** Helper to create a ROLE_CHANGE event. */
export function logRoleChange(event: Omit<Extract<LogEvent, { type: 'ROLE_CHANGE' }>, 'type' | 'timestamp'>): void {
  logStore.push({ ...event, type: 'ROLE_CHANGE', timestamp: Date.now() });
}

/** Helper to create an ELO_SYNC event. */
export function logEloSync(event: Omit<Extract<LogEvent, { type: 'ELO_SYNC' }>, 'type' | 'timestamp'>): void {
  logStore.push({ ...event, type: 'ELO_SYNC', timestamp: Date.now() });
}

/** Helper to create an API_BATCH event. */
export function logApiBatch(event: Omit<Extract<LogEvent, { type: 'API_BATCH' }>, 'type' | 'timestamp'>): void {
  logStore.push({ ...event, type: 'API_BATCH', timestamp: Date.now() });
}

/** Helper to create a CRON_TICK event. */
export function logCronTick(event: Omit<Extract<LogEvent, { type: 'CRON_TICK' }>, 'type' | 'timestamp'>): void {
  logStore.push({ ...event, type: 'CRON_TICK', timestamp: Date.now() });
}

/** Helper to create a VERIFICATION event. */
export function logVerification(event: Omit<Extract<LogEvent, { type: 'VERIFICATION' }>, 'type' | 'timestamp'>): void {
  logStore.push({ ...event, type: 'VERIFICATION', timestamp: Date.now() });
}

/** Helper to create an LFG_ACTION event. */
export function logLfgAction(event: Omit<Extract<LogEvent, { type: 'LFG_ACTION' }>, 'type' | 'timestamp'>): void {
  logStore.push({ ...event, type: 'LFG_ACTION', timestamp: Date.now() });
}

/** Helper to create an ERROR event. */
export function logError(event: Omit<Extract<LogEvent, { type: 'ERROR' }>, 'type' | 'timestamp'>): void {
  logStore.push({ ...event, type: 'ERROR', timestamp: Date.now() });
}

/** Re-export store for direct access (TUI, export, stats). */
export { logStore } from './store.js';
export type { LogEvent, LogFilter } from './events.js';
export { EVENT_TYPE_LABELS, EVENT_TYPE_COLORS, eventSummary, eventDetails } from './events.js';