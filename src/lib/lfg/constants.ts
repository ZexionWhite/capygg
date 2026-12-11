import type { LaneKey } from '../profile/stats.js';

/** Tipos de partida que se pueden buscar. `roleKey` es el rol de cola (de `/setup`) que recibe el ping. */
export const LFG_QUEUES = {
	SOLO: { label: 'Ranked Solo/Duo', short: 'Solo/Duo', roleKey: 'QUEUE_SOLO', defaultSlots: 2, maxSlots: 2 },
	FLEX: { label: 'Ranked Flex', short: 'Flex', roleKey: 'QUEUE_FLEX', defaultSlots: 5, maxSlots: 5 },
	NORMALS: { label: 'Normals', short: 'Normals', roleKey: 'QUEUE_NORMALS', defaultSlots: 5, maxSlots: 5 },
	ARAM: { label: 'ARAM', short: 'ARAM', roleKey: 'QUEUE_ARAM', defaultSlots: 5, maxSlots: 5 },
	ARENA: { label: 'Arena', short: 'Arena', roleKey: null, defaultSlots: 2, maxSlots: 2 },
	CUSTOM: { label: 'Personalizada', short: 'Custom', roleKey: null, defaultSlots: 10, maxSlots: 10 }
} as const;

export type LfgQueue = keyof typeof LFG_QUEUES;
export const LFG_QUEUE_KEYS = Object.keys(LFG_QUEUES) as LfgQueue[];

export function isLfgQueue(value: string): value is LfgQueue {
	return value in LFG_QUEUES;
}

/** Colas en las que se puede buscar dúo (las rankeds). */
export const DUO_QUEUES = ['SOLO', 'FLEX'] as const;
export type DuoQueue = (typeof DUO_QUEUES)[number];

export const LFG_TTL_MS = 30 * 60 * 1_000;
export const DUO_TTL_MS = 20 * 60 * 1_000;
/** A una misma persona no se le manda un DM de dúo más seguido que esto. */
export const DUO_DM_COOLDOWN_MS = 10 * 60 * 1_000;
/** Máximo de DMs por cada /duo, para no llenar a nadie de mensajes. */
export const DUO_MAX_DMS = 10;

export const LANE_LABELS: Record<LaneKey, string> = {
	TOP: 'Top',
	JUNGLE: 'Jungla',
	MID: 'Mid',
	ADC: 'ADC',
	SUPPORT: 'Support'
};

export type SeekRole = LaneKey | 'ANY';

export function laneLabel(role: string | null | undefined): string {
	if (!role || role === 'ANY') return 'Cualquiera';
	return LANE_LABELS[role as LaneKey] ?? role;
}

export const LFG_INTERACTION_IDS = {
	joinPrefix: 'lfg:join:',
	leavePrefix: 'lfg:leave:',
	closePrefix: 'lfg:close:'
} as const;

export const PREF_INTERACTION_IDS = {
	toggleLfg: 'pref:toggle:lfg',
	toggleDuo: 'pref:toggle:duo',
	queues: 'pref:queues',
	open: 'pref:open',
	duoOff: 'pref:duo:off'
} as const;
