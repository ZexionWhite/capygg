/** Secciones del panel y filtros de logs. */
export const NAV = [
	{ id: 'overview', label: 'Overview', key: '1' },
	{ id: 'logs', label: 'Logs', key: '2' },
	{ id: 'users', label: 'Users', key: '3' },
	{ id: 'accounts', label: 'LoL Accounts', key: '4' },
	{ id: 'guilds', label: 'Guilds', key: '5' },
	{ id: 'queue', label: 'Riot Queue', key: '6' },
	{ id: 'crons', label: 'Schedulers', key: '7' },
	{ id: 'metrics', label: 'API Metrics', key: '8' },
	{ id: 'database', label: 'Database', key: '9' },
	{ id: 'settings', label: 'Settings', key: '0' }
] as const;

export type Page = (typeof NAV)[number]['id'];
export type LogFilter = 'all' | 'info' | 'warn' | 'error' | 'debug';

export function getNavigationRows() {
	const midpoint = Math.ceil(NAV.length / 2);
	return Array.from({ length: midpoint }, (_, index) =>
		[NAV[index], NAV[index + midpoint]].filter((item): item is (typeof NAV)[number] => item !== undefined)
	);
}
