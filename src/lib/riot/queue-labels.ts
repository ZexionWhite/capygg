/** Human-readable names for Riot's League of Legends queue IDs. */
const QUEUE_LABELS: Readonly<Record<number, string>> = {
	0: 'Custom',
	400: 'Normal Draft',
	420: 'Ranked Solo/Duo',
	430: 'Normal Blind',
	440: 'Ranked Flex',
	450: 'ARAM',
	480: 'Swiftplay',
	490: 'Quickplay',
	700: 'Clash',
	710: 'Ranked 5s',
	720: 'ARAM Clash',
	830: 'Co-op vs AI (Intro)',
	840: 'Co-op vs AI (Beginner)',
	850: 'Co-op vs AI (Intermediate)',
	870: 'Co-op vs AI (Intro)',
	880: 'Co-op vs AI (Beginner)',
	890: 'Co-op vs AI (Intermediate)',
	900: 'URF',
	1020: 'One for All',
	1300: 'Nexus Blitz',
	1400: 'Ultimate Spellbook',
	1700: 'Arena',
	1710: 'Arena',
	1750: 'Arena',
	1900: 'Pick URF',
	2400: 'ARAM Mayhem'
};

const HOWLING_ABYSS_MAP_ID = 12;

/** Nombre para mostrar de una cola. Nunca muestra el número: si la cola no está en la lista, se describe por el mapa. */
export function getQueueLabel(queueId: number, mapId?: number | null): string {
	// La 710 no está en la lista oficial de Riot: en la Grieta son las 5v5 clasificatorias, pero se vio como ARAM Clash.
	if (queueId === 710 && mapId === HOWLING_ABYSS_MAP_ID) return 'ARAM Clash';
	const label = QUEUE_LABELS[queueId];
	if (label) return label;
	return mapId === HOWLING_ABYSS_MAP_ID ? 'ARAM' : 'Modo especial';
}
