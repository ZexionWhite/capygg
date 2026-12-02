import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const currentDirectory = dirname(fileURLToPath(import.meta.url));
export const rootDir = join(currentDirectory, '..', '..');
export const srcDir = join(rootDir, 'src');

export const ELO_TIERS = {
	Challenger: { color: '#55B9DC' },
	GrandMaster: { color: '#D94D42' },
	Master: { color: '#B45BDF' },
	Diamond: { color: '#6d6fe9' },
	Emerald: { color: '#20A878' },
	Platinum: { color: '#32B8A5' },
	Gold: { color: '#E5B83B' },
	Silver: { color: '#A9B5C5' },
	Bronze: { color: '#A8754C' },
	Iron: { color: '#795548' },
	Unranked: { color: '#737B83' }
} as const;

/**
 * Keys de roles que cambiaron de nombre: `keyVieja -> keyNueva`.
 * Al arrancar el bot y al correr /setup, las filas guardadas con la key vieja se pasan a la nueva
 * conservando el ID del rol de Discord, así el rol existente se renombra en vez de duplicarse.
 */
export const LEGACY_ROLE_KEYS: Readonly<Record<string, string>> = {
	Unraked: 'Unranked'
};

export const REGIONS = {
	LAS: { platform: 'la2', regionalRoute: 'americas' },
	LAN: { platform: 'la1', regionalRoute: 'americas' },
	BR: { platform: 'br1', regionalRoute: 'americas' },
	NA: { platform: 'na1', regionalRoute: 'americas' },
	EUW: { platform: 'euw1', regionalRoute: 'europe' },
	EUNE: { platform: 'eun1', regionalRoute: 'europe' },
	KR: { platform: 'kr', regionalRoute: 'asia' },
	JP: { platform: 'jp1', regionalRoute: 'asia' },
	OCE: { platform: 'oc1', regionalRoute: 'sea' },
	TR: { platform: 'tr1', regionalRoute: 'europe' }
} as const;

/** Nombre completo de cada región, para mostrar en listas y formularios. */
export const REGION_NAMES: Record<keyof typeof REGIONS, string> = {
	LAS: 'Latinoamérica Sur',
	LAN: 'Latinoamérica Norte',
	BR: 'Brasil',
	NA: 'Norteamérica',
	EUW: 'Europa Oeste',
	EUNE: 'Europa Nórdica y Este',
	KR: 'Corea',
	JP: 'Japón',
	OCE: 'Oceanía',
	TR: 'Turquía'
};

export const QUEUES = {
	SOLO: 'RANKED_SOLO_5x5',
	FLEX: 'RANKED_FLEX_SR'
} as const;

export const INTERACTION_IDS = {
	verifyStart: 'verify:start',
	verifyHelp: 'verify:help',
	helpPage: 'help:page',
	verifyReport: 'verify:report',
	verifyReportDmPrefix: 'verify:report-dm:',
	verifyAccountModal: 'verify:account',
	verifyReportModalPrefix: 'verify:report-modal:',
	verifyCheckPrefix: 'verify:check:',
	verifyCancelPrefix: 'verify:cancel:',
	verifyQueues: 'verify:queues'
} as const;

export const FORM_FIELD_IDS = {
	riotId: 'riot_id',
	region: 'region',
	queues: 'queues',
	notifications: 'notifications',
	category: 'category',
	description: 'description',
	reference: 'reference'
} as const;

export const PROFILE_ICON_CANDIDATES = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19] as const;

export const DATA_DRAGON_VERSION = '16.23.1';

export const VERIFICATION = {
	/** Tiempo que tiene el usuario para cambiar el icono y tocar el botón. */
	challengeTtlMs: 15 * 60 * 1_000,
	/** Espera entre cada comprobación contra Riot (la cache de Riot ronda los 5 minutos). */
	checkDelayMs: 5 * 60 * 1_000,
	/** Cantidad de comprobaciones antes de dar la verificación por fallida (5 y 10 minutos). */
	maxAttempts: 2,
	/** Cada cuánto el bot revisa si hay comprobaciones pendientes. */
	pollIntervalMs: 30 * 1_000
} as const;