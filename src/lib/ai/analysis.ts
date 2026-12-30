import { container } from '@sapphire/framework';
import { QUEUES } from '../constants.js';
import { getQueueLabel } from '../riot/queue-labels.js';
import { itemName, runeName } from './lol-data.js';
import { summarizeMember } from './profiles.js';

/**
 * Análisis de partidas a partir de lo que el bot ya guardó en su base. Nada de esto sale de la memoria del modelo:
 * si un dato no está guardado (por ejemplo las runas de una partida vieja), se dice, no se inventa.
 */
export type QueueFilter = 'solo' | 'flex' | 'ranked' | 'aram' | 'normales' | 'arena' | 'todas';

export const QUEUE_FILTERS: readonly QueueFilter[] = ['solo', 'flex', 'ranked', 'aram', 'normales', 'arena', 'todas'];
const QUEUE_IDS: Record<QueueFilter, number[] | null> = { solo: [420], flex: [440], ranked: [420, 440], aram: [450, 2400], normales: [400, 430, 490], arena: [1700, 1710], todas: null };

export const HEADER = 'DATOS DE LA BASE DE CAPYGG (reales; solo incluyen las partidas que el bot guardó):';
const TIME_ZONE = 'America/Argentina/Buenos_Aires';

const SPELLS: Record<number, string> = { 1: 'Cleanse', 3: 'Exhaust', 4: 'Flash', 6: 'Ghost', 7: 'Heal', 11: 'Smite', 12: 'Teleport', 14: 'Ignite', 21: 'Barrier', 32: 'Mark' };

interface Row {
	matchId: string;
	championName: string;
	teamId: number | null;
	teamPosition: string | null;
	win: boolean;
	kills: number;
	deaths: number;
	assists: number;
	totalMinionsKilled: number | null;
	neutralMinionsKilled: number | null;
	totalDamageDealtToChampions: number | null;
	goldEarned: number | null;
	visionScore: number | null;
	item0: number | null;
	item1: number | null;
	item2: number | null;
	item3: number | null;
	item4: number | null;
	item5: number | null;
	summoner1Id: number | null;
	summoner2Id: number | null;
	perksJson: string | null;
	match: { queueId: number; queueLabel: string; gameStartTimestamp: Date; gameDuration: number; gameVersion: string | null };
}

const kda = (row: { kills: number; deaths: number; assists: number }) => ((row.kills + row.assists) / Math.max(1, row.deaths)).toFixed(1);
const cs = (row: Row) => (row.totalMinionsKilled ?? 0) + (row.neutralMinionsKilled ?? 0);
const csPerMin = (row: Row) => (cs(row) / Math.max(1, row.match.gameDuration / 60)).toFixed(1);
const date = (value: Date) => value.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: TIME_ZONE });
const minutes = (seconds: number) => Math.round(seconds / 60);
const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const pct = (wins: number, games: number) => `${games > 0 ? Math.round((wins / games) * 100) : 0}%`;

async function participantRows(puuid: string, filter: QueueFilter, take: number): Promise<Row[]> {
	const queues = QUEUE_IDS[filter];
	const rows = await container.prisma.matchParticipant.findMany({
		where: { puuid, ...(queues ? { match: { queueId: { in: queues } } } : {}) },
		orderBy: { match: { gameStartTimestamp: 'desc' } },
		take,
		include: { match: { select: { queueId: true, queueLabel: true, gameStartTimestamp: true, gameDuration: true, gameVersion: true } } }
	});
	return rows as Row[];
}

async function puuidOf(discordId: string): Promise<string | null> {
	const account = await container.prisma.riotAccount.findUnique({ where: { discordId } });
	return account?.puuid ?? null;
}

const NO_ACCOUNT = (name: string) => `${name} no tiene una cuenta de LoL vinculada: no hay datos.`;

/* -------------------------------------------------------------------------- */

export async function matchHistory(discordId: string, name: string, filter: QueueFilter, count: number): Promise<string> {
	const puuid = await puuidOf(discordId);
	if (!puuid) return NO_ACCOUNT(name);

	const rows = await participantRows(puuid, filter, Math.min(12, Math.max(1, count)));
	if (rows.length === 0) return `${HEADER}\n${name}: no hay partidas guardadas${filter === 'todas' ? '' : ` en ${filter}`}.`;

	const wins = rows.filter((row) => row.win).length;
	const lines = rows.map(
		(row, index) =>
			`${index + 1}. ${date(row.match.gameStartTimestamp)} · ${row.match.queueLabel} · ${row.win ? 'Victoria' : 'Derrota'} · ${row.championName}${row.teamPosition ? ` (${row.teamPosition})` : ''} ${row.kills}/${row.deaths}/${row.assists} (KDA ${kda(row)}) · ${cs(row)} CS (${csPerMin(row)}/min) · ${row.totalDamageDealtToChampions ?? '?'} de daño · ${minutes(row.match.gameDuration)} min`
	);
	return `${HEADER}\n${name} — últimas ${rows.length} partidas (${wins}V ${rows.length - wins}D):\n${lines.join('\n')}`;
}

/** Runas guardadas en forma compacta ({p, s, k, x}) a texto. */
async function describePerks(perksJson: string | null): Promise<string> {
	if (perksJson === null) return 'runas: no guardadas (partida anterior a que el bot las guardara)';
	if (perksJson === '') return 'runas: este modo no tiene';

	try {
		const perks = JSON.parse(perksJson) as { p?: number | null; s?: number | null; k?: number[]; x?: number[] };
		const ids = perks.k ?? [];
		const names = await Promise.all(ids.map((id) => runeName(id)));
		const [primaryTree, secondaryTree] = await Promise.all([runeName(perks.p), runeName(perks.s)]);
		const primary = names.slice(0, 4).filter(Boolean).join(', ');
		const secondary = names.slice(4, 6).filter(Boolean).join(', ');
		return `runas: ${primaryTree ?? '?'} (${primary || '?'}) + ${secondaryTree ?? '?'} (${secondary || '?'})`;
	} catch {
		return 'runas: no se pudieron leer';
	}
}

async function topItems(rows: Row[]): Promise<string[]> {
	const counts = new Map<number, number>();
	for (const row of rows) for (const id of [row.item0, row.item1, row.item2, row.item3, row.item4, row.item5]) if (id) counts.set(id, (counts.get(id) ?? 0) + 1);

	const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6);
	return Promise.all(top.map(async ([id, times]) => `${(await itemName(id)) ?? `ítem ${id}`} (${times}/${rows.length})`));
}

async function topKeystones(rows: Row[]): Promise<string[]> {
	const counts = new Map<number, number>();
	for (const row of rows) {
		if (!row.perksJson) continue;
		try {
			const keystone = (JSON.parse(row.perksJson) as { k?: number[] }).k?.[0];
			if (keystone) counts.set(keystone, (counts.get(keystone) ?? 0) + 1);
		} catch {
			// se ignora una fila ilegible
		}
	}
	const top = [...counts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
	return Promise.all(top.map(async ([id, times]) => `${(await runeName(id)) ?? `runa ${id}`} (${times})`));
}

/** Rendimiento por campeón. Con `championKey` además muestra sus ítems y runas más usados (la "build habitual"). */
export async function championPerformance(discordId: string, name: string, filter: QueueFilter, championKey?: string): Promise<string> {
	const puuid = await puuidOf(discordId);
	if (!puuid) return NO_ACCOUNT(name);

	const rows = await participantRows(puuid, filter, 300);
	if (rows.length === 0) return `${HEADER}\n${name}: no hay partidas guardadas.`;

	if (!championKey) {
		const byChampion = new Map<string, Row[]>();
		for (const row of rows) byChampion.set(row.championName, [...(byChampion.get(row.championName) ?? []), row]);
		const top = [...byChampion.entries()].sort((a, b) => b[1].length - a[1].length).slice(0, 6);
		return `${HEADER}\n${name} — campeones más jugados (${rows.length} partidas):\n${top.map(([champion, list]) => `- ${champion}: ${list.length} partidas, ${pct(list.filter((row) => row.win).length, list.length)} de victorias, KDA ${(average(list.map((row) => (row.kills + row.assists) / Math.max(1, row.deaths)))).toFixed(1)}`).join('\n')}`;
	}

	const list = rows.filter((row) => row.championName === championKey);
	if (list.length === 0) return `${HEADER}\n${name} no tiene partidas guardadas con ${championKey}.`;

	const wins = list.filter((row) => row.win).length;
	const [items, keystones] = await Promise.all([topItems(list), topKeystones(list)]);
	const withRunes = list.filter((row) => row.perksJson).length;
	return [
		`${HEADER}`,
		`${name} con ${championKey}: ${list.length} partidas, ${pct(wins, list.length)} de victorias (${wins}V ${list.length - wins}D).`,
		`Promedios: KDA ${average(list.map((row) => (row.kills + row.assists) / Math.max(1, row.deaths))).toFixed(1)} · ${average(list.map((row) => cs(row) / Math.max(1, row.match.gameDuration / 60))).toFixed(1)} CS/min · ${Math.round(average(list.map((row) => row.totalDamageDealtToChampions ?? 0)))} de daño · ${Math.round(average(list.map((row) => row.goldEarned ?? 0)))} de oro.`,
		`Ítems finales más usados: ${items.join(', ') || 'sin datos'}.`,
		withRunes > 0 ? `Runas más usadas (piedra clave): ${keystones.join(', ') || 'sin datos'} (en ${withRunes} partidas con runas guardadas).` : 'Runas: todavía no hay partidas con runas guardadas con este campeón.'
	].join('\n');
}

async function recentStats(puuid: string): Promise<string> {
	const rows = await participantRows(puuid, 'todas', 30);
	if (rows.length === 0) return 'sin partidas guardadas';

	const wins = rows.filter((row) => row.win).length;
	return `últimas ${rows.length}: ${pct(wins, rows.length)} de victorias, KDA ${average(rows.map((row) => (row.kills + row.assists) / Math.max(1, row.deaths))).toFixed(1)}, ${average(rows.map((row) => cs(row) / Math.max(1, row.match.gameDuration / 60))).toFixed(1)} CS/min, ${Math.round(average(rows.map((row) => row.totalDamageDealtToChampions ?? 0)))} de daño promedio`;
}

export async function comparePlayers(a: { id: string; name: string }, b: { id: string; name: string }): Promise<string> {
	const [accountA, accountB] = await Promise.all([puuidOf(a.id), puuidOf(b.id)]);
	const part = async (person: { id: string; name: string }, puuid: string | null) => (puuid ? `${await summarizeMember(person.id, person.name)}\n  Rendimiento reciente → ${await recentStats(puuid)}` : NO_ACCOUNT(person.name));
	return `${HEADER}\n${await part(a, accountA)}\n\n${await part(b, accountB)}`;
}

export async function eloEvolution(discordId: string, name: string): Promise<string> {
	const puuid = await puuidOf(discordId);
	if (!puuid) return NO_ACCOUNT(name);

	const { prisma } = container;
	const [history, finals] = await Promise.all([
		prisma.rankHistory.findMany({ where: { puuid, queue: QUEUES.SOLO }, orderBy: { capturedAt: 'desc' }, take: 15 }),
		prisma.seasonFinal.findMany({ where: { puuid, queue: QUEUES.SOLO }, orderBy: { season: 'desc' }, take: 6 })
	]);

	if (history.length === 0 && finals.length === 0) return `${HEADER}\n${name}: todavía no hay historial de rango guardado (se empezó a guardar hace poco).`;

	const lines = [HEADER, `${name} — evolución en Solo/Duo (del más nuevo al más viejo):`];
	for (const row of history as Array<{ capturedAt: Date; tier: string; division: string; lp: number; wins: number; losses: number; season: number }>) {
		lines.push(`- ${date(row.capturedAt)}: ${row.tier === 'UNRANKED' ? 'sin rango' : `${row.tier} ${row.division} ${row.lp} LP`} (${row.wins}V ${row.losses}D, S${row.season})`);
	}
	const closed = (finals as Array<{ season: number; tier: string; division: string }>).filter((row) => row.tier !== 'UNRANKED');
	if (closed.length > 0) lines.push(`Rango final de seasons cerradas: ${closed.map((row) => `S${row.season} ${row.tier} ${row.division}`).join(' · ')}.`);
	return lines.join('\n');
}

/** Detalle de la N-ésima partida más reciente (1 = la última): ítems, runas, hechizos y el rival de línea. */
export async function matchDetail(discordId: string, name: string, filter: QueueFilter, index: number): Promise<string> {
	const puuid = await puuidOf(discordId);
	if (!puuid) return NO_ACCOUNT(name);

	const rows = await participantRows(puuid, filter, Math.min(20, Math.max(1, index)));
	const row = rows[Math.min(rows.length, Math.max(1, index)) - 1];
	if (!row || rows.length < index) return `${HEADER}\n${name}: no tengo una partida número ${index} guardada${filter === 'todas' ? '' : ` en ${filter}`}.`;

	const items = (await Promise.all([row.item0, row.item1, row.item2, row.item3, row.item4, row.item5].map((id) => (id ? itemName(id) : null)))).filter(Boolean);
	const spells = [row.summoner1Id, row.summoner2Id].map((id) => (id ? (SPELLS[id] ?? `hechizo ${id}`) : null)).filter(Boolean);

	const lines = [
		HEADER,
		`${name} — partida ${date(row.match.gameStartTimestamp)} · ${row.match.queueLabel} · parche ${row.match.gameVersion?.split('.').slice(0, 2).join('.') ?? '?'} · ${minutes(row.match.gameDuration)} min · ${row.win ? 'VICTORIA' : 'DERROTA'}`,
		`${row.championName}${row.teamPosition ? ` en ${row.teamPosition}` : ''}: ${row.kills}/${row.deaths}/${row.assists} (KDA ${kda(row)}) · ${cs(row)} CS (${csPerMin(row)}/min) · ${row.totalDamageDealtToChampions ?? '?'} de daño · ${row.goldEarned ?? '?'} de oro · visión ${row.visionScore ?? '?'}`,
		`Hechizos: ${spells.join(' + ') || 'sin datos'} · Ítems finales: ${items.join(', ') || 'sin datos'}`,
		await describePerks(row.perksJson)
	];

	// Rival de línea: mismo puesto, equipo contrario. Sirve para ver si ganó o perdió la línea.
	if (row.teamPosition && row.teamId !== null) {
		const opponent = (await container.prisma.matchParticipant.findFirst({ where: { matchId: row.matchId, teamPosition: row.teamPosition, teamId: { not: row.teamId } } })) as Row | null;
		if (opponent) {
			const goldDiff = (row.goldEarned ?? 0) - (opponent.goldEarned ?? 0);
			lines.push(`Rival de línea: ${opponent.championName} ${opponent.kills}/${opponent.deaths}/${opponent.assists} · ${(opponent.totalMinionsKilled ?? 0) + (opponent.neutralMinionsKilled ?? 0)} CS · ${opponent.goldEarned ?? '?'} de oro (diferencia de oro: ${goldDiff >= 0 ? '+' : ''}${goldDiff}).`);
		}
	}

	lines.push('No tengo datos minuto a minuto (orden de compra, oro a los 10 minutos): la base guarda el resultado final de cada partida.');
	return lines.join('\n');
}

export function parseFilter(value: unknown, fallback: QueueFilter = 'todas'): QueueFilter {
	return typeof value === 'string' && (QUEUE_FILTERS as readonly string[]).includes(value.toLowerCase()) ? (value.toLowerCase() as QueueFilter) : fallback;
}

export { getQueueLabel };
