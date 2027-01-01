import { EventEmitter } from 'node:events';
import { eventLogLevel, type AppLogLevel, type LogEvent } from './events.js';

const MAX_EVENTS = 10_000;
const TRIM_THRESHOLD = 10_000;

/**
 * Centralized log store — single source of truth for all structured events.
 * Feeds the TUI, provides query API, emits on new events.
 */
export class LogStore extends EventEmitter {
  private events: LogEvent[] = [];
  private readonly byType = new Map<LogEvent['type'], number[]>();
  private readonly byGuild = new Map<string, number[]>();
  private readonly byUser = new Map<string, number[]>();

  /** Add a new event. Emits 'event' for live tail. */
  push(event: LogEvent): void {
    const index = this.events.length;
    this.events.push(event);

    // Index by type
    const typeIdx = this.byType.get(event.type) ?? [];
    typeIdx.push(index);
    this.byType.set(event.type, typeIdx);

    // Index by guild
    if ('guildId' in event && event.guildId) {
      const guildIdx = this.byGuild.get(event.guildId) ?? [];
      guildIdx.push(index);
      this.byGuild.set(event.guildId, guildIdx);
    }

    // Index by user
    if ('userId' in event && event.userId) {
      const userIdx = this.byUser.get(event.userId) ?? [];
      userIdx.push(index);
      this.byUser.set(event.userId, userIdx);
    }

    // Trim old events if over threshold
    if (this.events.length > TRIM_THRESHOLD) {
      this.trimOldEvents();
    }

    this.emit('event', event);
  }

  /** Get all events (newest first). */
  getAll(): LogEvent[] {
    return [...this.events].reverse();
  }

  /** Query events with filters. Returns newest first. */
  query(filters: {
    types?: LogEvent['type'][];
    level?: AppLogLevel;
    guildId?: string;
    userId?: string;
    since?: number;
    until?: number;
    limit?: number;
  } = {}): LogEvent[] {
    let candidateIndices: number[] = [];

    // Start with the most restrictive filter
    if (filters.types && filters.types.length > 0) {
      for (const type of filters.types) {
        const idx = this.byType.get(type) ?? [];
        candidateIndices.push(...idx);
      }
      // Deduplicate
      candidateIndices = [...new Set(candidateIndices)];
    } else if (filters.guildId) {
      candidateIndices = [...(this.byGuild.get(filters.guildId) ?? [])];
    } else if (filters.userId) {
      candidateIndices = [...(this.byUser.get(filters.userId) ?? [])];
    } else {
      candidateIndices = this.events.map((_, i) => i);
    }

    // Apply remaining filters
    const since = filters.since ?? 0;
    const until = filters.until ?? Infinity;

    const results: LogEvent[] = [];
    for (const idx of candidateIndices) {
      const event = this.events[idx];
      if (!event) continue;
      if (event.timestamp < since) continue;
      if (event.timestamp > until) continue;
      if (filters.level && eventLogLevel(event) !== filters.level) continue;
      if (filters.guildId && (!('guildId' in event) || event.guildId !== filters.guildId)) continue;
      if (filters.userId && (!('userId' in event) || event.userId !== filters.userId)) continue;
      results.push(event);
    }

    // Newest first
    results.sort((a, b) => b.timestamp - a.timestamp);

    if (filters.limit) return results.slice(0, filters.limit);
    return results;
  }

  /** Get stats for dashboard. */
  getStats(): {
    total: number;
    byType: Record<LogEvent['type'], number>;
    byGuild: Record<string, number>;
    byUser: Record<string, number>;
    errorsLastHour: number;
    eventsLastHour: number;
  } {
    const now = Date.now();
    const hourAgo = now - 60 * 60 * 1000;

    const byType: Record<LogEvent['type'], number> = {
      COMMAND: 0,
      APP_LOG: 0,
      ROLE_CHANGE: 0,
      ELO_SYNC: 0,
      API_BATCH: 0,
      CRON_TICK: 0,
      VERIFICATION: 0,
      LFG_ACTION: 0,
      ERROR: 0,
    };

    let errorsLastHour = 0;
    let eventsLastHour = 0;

    for (const event of this.events) {
      byType[event.type]++;
      if (event.timestamp >= hourAgo) {
        eventsLastHour++;
        if (event.type === 'ERROR') errorsLastHour++;
      }
    }

    // By guild (last 1000 events for performance)
    const byGuild: Record<string, number> = {};
    const byUser: Record<string, number> = {};
    for (let i = Math.max(0, this.events.length - 1000); i < this.events.length; i++) {
      const event = this.events[i];
      if ('guildId' in event && event.guildId) {
        byGuild[event.guildId] = (byGuild[event.guildId] ?? 0) + 1;
      }
      if ('userId' in event && event.userId) {
        byUser[event.userId] = (byUser[event.userId] ?? 0) + 1;
      }
    }

    return {
      total: this.events.length,
      byType,
      byGuild,
      byUser,
      errorsLastHour,
      eventsLastHour,
    };
  }

  /** Export events as JSONL (newest first). */
  exportJsonl(filters: Parameters<typeof this.query>[0] = {}): string {
    const events = this.query({ ...filters, limit: filters.limit ?? MAX_EVENTS });
    return events.map((e) => JSON.stringify(e)).join('\n');
  }

  /** Export last N events as JSON array. */
  exportJson(limit = 200): string {
    const events = this.getAll().slice(0, limit);
    return JSON.stringify(events, null, 2);
  }

  /** Clear all events (for testing). */
  clear(): void {
    this.events = [];
    this.byType.clear();
    this.byGuild.clear();
    this.byUser.clear();
  }

  private trimOldEvents(): void {
    const toRemove = this.events.length - MAX_EVENTS;
    if (toRemove <= 0) return;

    this.events = this.events.slice(toRemove);

    // Rebuild indices (simpler than incremental update)
    this.byType.clear();
    this.byGuild.clear();
    this.byUser.clear();

    for (let i = 0; i < this.events.length; i++) {
      const event = this.events[i];
      const typeIdx = this.byType.get(event.type) ?? [];
      typeIdx.push(i);
      this.byType.set(event.type, typeIdx);

      if ('guildId' in event && event.guildId) {
        const guildIdx = this.byGuild.get(event.guildId) ?? [];
        guildIdx.push(i);
        this.byGuild.set(event.guildId, guildIdx);
      }

      if ('userId' in event && event.userId) {
        const userIdx = this.byUser.get(event.userId) ?? [];
        userIdx.push(i);
        this.byUser.set(event.userId, userIdx);
      }
    }
  }
}

export const logStore = new LogStore();