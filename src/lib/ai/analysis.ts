import { container } from '@sapphire/framework';
import { and, optionalFilters, or } from '@prisma/orm-postgres/orm-client';
import { QUEUES } from '../constants.js';
import { dataDragonVersionForGame } from '../ddragon.js';
import { analyzeMatchTimeline } from '../riot/timeline-analysis.js';
import { locateSummonersRiftZone } from '../riot/map-zones.js';
import { buildMatchCoachEvidence } from '../riot/match-coach.js';
import { getQueueLabel } from '../riot/queue-labels.js';
import {
	BEHAVIOR_ANALYSIS_VERSION,
	formatBehaviorPatterns,
	parseBehaviorMetricsJson,
	parseBehaviorPatternsJson,
	normalizeBehaviorRole,
	summarizeBehaviorProfile,
	type BehaviorSample
} from '../riot/behavior-analysis.js';
import { itemName, runeName } from './lol-data.js';
import { summarizeMember } from './profiles.js';

/**
 * Análisis de partidas a partir de lo que el bot ya guardó en su base. Nada de esto sale de la memoria del modelo:
 * si un dato no está guardado (por ejemplo las runas de una partida vieja), se dice, no se inventa.
 */
export type QueueFilter = 'solo' | 'flex' | 'ranked' | 'aram' | 'normales' | 'arena' | 'todas';

export const QUEUE_FILTERS: readonly QueueFilter[] = ['solo', 'flex', 'ranked', 'aram', 'normales', 'arena', 'todas'];
const QUEUE_IDS: Record<QueueFilter, number[] | null> = {
	solo: [420],
	flex: [440],
	ranked: [420, 440],
	aram: [450, 2400],
	normales: [400, 430, 490],
	arena: [1700, 1710],
	todas: null
};

export const HEADER = 'DATOS DE LA BASE DE CAPYGG (reales; solo incluyen las partidas que el bot guardó):';
const TIME_ZONE = 'America/Argentina/Buenos_Aires';

const SPELLS: Record<number, string> = {
	1: 'Cleanse',
	3: 'Exhaust',
	4: 'Flash',
	6: 'Ghost',
	7: 'Heal',
	11: 'Smite',
	12: 'Teleport',
	14: 'Ignite',
	21: 'Barrier',
	32: 'Mark'
};

interface Row {
	matchId: string;
	participantId: number | null;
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
	totalDamageTaken: number | null;
	totalHeal: number | null;
	totalDamageShieldedOnTeammates: number | null;
	timeCCingOthers: number | null;
	totalTimeSpentDead: number | null;
	damageDealtToObjectives: number | null;
	damageDealtToTurrets: number | null;
	goldSpent: number | null;
	champLevel: number | null;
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
	match: {
		queueId: number;
		queueLabel: string;
		gameStartTimestamp: Date;
		gameDuration: number;
		gameVersion: string | null;
		mapId?: number | null;
		rawMatchStatus?: string;
		timelineJson?: string | null;
		timelineStatus?: string;
		timelineFetchedAt?: Date | null;
		timelineDataStatus?: string;
	};
}

const kda = (row: { kills: number; deaths: number; assists: number }) => ((row.kills + row.assists) / Math.max(1, row.deaths)).toFixed(1);
const cs = (row: Row) => (row.totalMinionsKilled ?? 0) + (row.neutralMinionsKilled ?? 0);
const csPerMin = (row: Row) => (cs(row) / Math.max(1, row.match.gameDuration / 60)).toFixed(1);
const date = (value: Date) => value.toLocaleDateString('es-AR', { day: '2-digit', month: '2-digit', timeZone: TIME_ZONE });
const minutes = (seconds: number) => Math.round(seconds / 60);
const clock = (milliseconds: number) =>
	`${Math.floor(milliseconds / 60_000)}:${String(Math.floor((milliseconds % 60_000) / 1_000)).padStart(2, '0')}`;
const mapLocation = (mapId: number | null | undefined, x: number | null, y: number | null) => {
	if (x === null || y === null) return 'ubicación no informada';
	const zone = locateSummonersRiftZone(mapId ?? null, x, y);
	return zone ? `${zone} (${x}, ${y})` : `coordenadas (${x}, ${y})`;
};
const average = (values: number[]) => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);
const averagePresent = (values: Array<number | null>) => {
	const present = values.filter((value): value is number => value !== null);
	return present.length ? average(present) : null;
};
const pct = (wins: number, games: number) => `${games > 0 ? Math.round((wins / games) * 100) : 0}%`;

async function participantRows(puuid: string, filter: QueueFilter, take: number, includeTimeline = false): Promise<Row[]> {
	const queues = QUEUE_IDS[filter];
	const matches = container.prisma.orm.public.MatchRecord.where((match) => match.participants.some({ puuid }))
		.with((matches) => queues && matches.where((match) => match.queueId.in(queues)))
		.orderBy((match) => match.gameStartTimestamp.desc())
		.limit(take);
	if (includeTimeline) {
		const rows = await matches
			.select('queueId', 'queueLabel', 'gameStartTimestamp', 'gameDuration', 'gameVersion', 'mapId', 'rawMatchStatus', 'timelineJson', 'timelineStatus', 'timelineFetchedAt', 'timelineDataStatus')
			.include('participants', (participants) => participants.where({ puuid }))
			.all();
		return rows.flatMap(({ participants, ...match }) => participants.map((participant) => ({ ...participant, match })));
	}
	const rows = await matches
		.select('queueId', 'queueLabel', 'gameStartTimestamp', 'gameDuration', 'gameVersion')
		.include('participants', (participants) => participants.where({ puuid }))
		.all();
	return rows.flatMap(({ participants, ...match }) => participants.map((participant) => ({ ...participant, match })));
}

async function puuidOf(discordId: string): Promise<string | null> {
	const account = await container.prisma.orm.public.RiotAccount.where({ discordId }).first();
	return account?.puuid ?? null;
}

const NO_ACCOUNT = (name: string) => `${name} no tiene una cuenta de LoL vinculada: no hay datos.`;

/* -------------------------------------------------------------------------- */

const behaviorMetricLabels: Partial<Record<string, string>> = {
	deathsPer10: 'muertes/10 min',
	csPerMinute: 'CS/min',
	earlyEngagementsPer10: 'participación temprana/10 min',
	killParticipation: 'participación en kills',
	earlyCsPerMinute: 'CS/min temprano',
	lateCsPerMinute: 'CS/min tardío',
	csRateChange: 'cambio de CS/min',
	laneGoldDiff10: 'diferencia de oro al min 10',
	laneXpDiff10: 'diferencia de XP al min 10',
	laneCsDiff10: 'diferencia de CS al min 10',
	damageShare: 'porción del daño del equipo',
	damagePer10: 'daño/10 min',
	objectiveDamageShare: 'porción del daño a objetivos',
	jungleCsPerMinute: 'CS de jungla/min',
	roamSampleShare: 'muestras fuera de línea',
	mapZoneCount: 'zonas del mapa visitadas',
	objectivePresenceShare: 'presencia cerca de objetivos',
	visionScorePer10: 'visión/10 min',
	shutdownGoldLost: 'oro de shutdown entregado',
	multiEnemyDeathShare: 'muertes con 3+ rivales involucrados',
	isolatedDeathShare: 'muertes sin aliado cercano en la muestra',
	deathsWhileLaneAhead: 'muertes estando delante del rival de rol'
};

async function storedBehaviorProfile(puuid: string, name: string, profileKeys: string[]): Promise<string> {
	const sections: string[] = [];
	for (const profileKey of profileKeys) {
		const parts = profileKey.split(':');
		const queueId = Number(parts[1]);
		const isAll = profileKey === 'all';
		const hasQueue = !isAll && Number.isSafeInteger(queueId);
		const hasRole = profileKey.startsWith('role:') || profileKey.startsWith('role_champion:');
		const hasChampion = profileKey.startsWith('champion:') || profileKey.startsWith('role_champion:');
		const hasValidPrefix =
			profileKey.startsWith('queue:') || profileKey.startsWith('role:') || profileKey.startsWith('champion:') || profileKey.startsWith('role_champion:');
		if (!isAll && (!hasValidPrefix || !hasQueue || (hasRole && !parts[2]) || (hasChampion && !Number.isSafeInteger(Number(parts[hasRole ? 3 : 2]))))) {
			container.logger.warn(`Invalid internal behavior profile key "${profileKey}".`);
			continue;
		}
		const rows = await container.prisma.orm.public.PlayerMatchBehavior.where({
			puuid,
			status: 'available',
			algorithmVersion: BEHAVIOR_ANALYSIS_VERSION
		})
			.with(
				optionalFilters({
					queueId: hasQueue ? queueId : undefined,
					role: hasRole ? parts[2] : undefined,
					championId: hasChampion ? Number(parts[hasRole ? 3 : 2]) : undefined
				})
			)
			.orderBy([(behavior) => behavior.gameStartTimestamp.desc(), (behavior) => behavior.matchId.desc()])
			.limit(50)
			.select('matchId', 'gameStartTimestamp', 'championId', 'championName', 'metricsJson')
			.all();
		const samples: BehaviorSample[] = [];
		for (const row of rows) {
			if (row.metricsJson === null) {
				container.logger.warn(`Behavior metrics are missing for ${row.matchId}; excluding it from the AI profile.`);
				continue;
			}
			try {
				samples.push({
					matchId: row.matchId,
					gameStartTimestamp: row.gameStartTimestamp,
					championId: row.championId,
					championName: row.championName,
					metrics: parseBehaviorMetricsJson(row.metricsJson)
				});
			} catch (error) {
				container.logger.warn(`Stored behavior metrics are invalid for ${row.matchId}; excluding it from the AI profile.`, error);
			}
		}
		if (samples.length === 0) continue;
		const summary = summarizeBehaviorProfile(samples, 20, profileKey);
		const measuredMetrics = Object.entries(behaviorMetricLabels)
			.map(([key, label]) => {
				const value = summary.metrics[key as keyof typeof summary.metrics];
				return value?.mean === null || value?.mean === undefined
					? null
					: `${label}: ${value.mean.toFixed(2)} (${value.count} partidas medibles)`;
			})
			.filter((value): value is string => value !== null);
		const trendLines = summary.trends.map(
			(trend) =>
				`${trend.label}: ${trend.previous.toFixed(2)} → ${trend.recent.toFixed(2)} (${trend.direction}, ${trend.delta >= 0 ? '+' : ''}${trend.delta.toFixed(2)})`
		);
		sections.push(
			[
				`${profileKey} — muestra de ${summary.sampleSize} partidas recientes, actualizada ${date(samples[0]!.gameStartTimestamp)}.`,
				measuredMetrics.length ? `Métricas: ${measuredMetrics.join('; ')}.` : '',
				summary.patterns.length
					? `Patrones recurrentes:\n${formatBehaviorPatterns(summary.patterns)}`
					: 'Todavía no hay patrones recurrentes con evidencia suficiente.',
				trendLines.length ? `Evolución entre mitades de la muestra:\n- ${trendLines.join('\n- ')}` : '',
				'Las tendencias describen datos observados, no habilidad absoluta ni causas; las muestras de mapa son discretas.'
			]
				.filter(Boolean)
				.join('\n')
		);
	}
	if (sections.length === 0) {
		return `${name}: todavía no hay perfiles conductuales calculados para esta cola. El análisis aparece a medida que se procesen partidas guardadas; hacen falta al menos 8 muestras válidas para detectar patrones recurrentes.`;
	}
	return sections.join('\n');
}

async function storedMatchBehavior(puuid: string, matchId: string): Promise<string> {
	const behavior = await container.prisma.orm.public.PlayerMatchBehavior.where({ matchId, puuid })
		.select('status', 'algorithmVersion', 'metricsJson', 'patternsJson')
		.first();
	if (!behavior || behavior.status !== 'available' || behavior.algorithmVersion !== BEHAVIOR_ANALYSIS_VERSION) {
		return 'El análisis conductual de esta partida todavía no está calculado.';
	}
	if (behavior.metricsJson === null || behavior.patternsJson === null) {
		return 'El análisis conductual de esta partida quedó incompleto; no infiero señales faltantes.';
	}
	try {
		const metrics = parseBehaviorMetricsJson(behavior.metricsJson);
		const patterns = parseBehaviorPatternsJson(behavior.patternsJson);
		const observations = [
			`${metrics.killsPer10.toFixed(2)} kills/10 min`,
			`${metrics.deathsPer10.toFixed(2)} muertes/10 min`,
			metrics.csPerMinute === null ? null : `${metrics.csPerMinute.toFixed(2)} CS/min`,
			metrics.killParticipation === null ? null : `${Math.round(metrics.killParticipation * 100)}% de participación en kills`
		].filter((value): value is string => value !== null);
		return `Señales automáticas de esta partida: ${observations.join('; ')}.\n${formatBehaviorPatterns(patterns)}`;
	} catch (error) {
		container.logger.warn(`No pude interpretar el análisis conductual de la partida ${matchId}.`, error);
		return 'El análisis conductual guardado tiene formato inválido; no infiero patrones a partir de él.';
	}
}

export async function playerBehaviorProfile(
	discordId: string,
	name: string,
	filter: QueueFilter = 'solo',
	scope: { championName?: string; role?: string | null } = {}
): Promise<string> {
	const puuid = await puuidOf(discordId);
	if (!puuid) return NO_ACCOUNT(name);
	const queues = QUEUE_IDS[filter];
	const role = normalizeBehaviorRole(scope.role ?? null);
	let championId: number | null = null;
	if (scope.championName) {
		const championName = scope.championName;
		const match = await container.prisma.orm.public.MatchRecord
			.where((match) => match.participants.some({ puuid, championName }))
			.with((matches) => queues && matches.where((match) => match.queueId.in(queues)))
			.orderBy((match) => match.gameStartTimestamp.desc())
			.select('matchId')
			.include('participants', (participants) =>
				participants.where({ puuid, championName }).select('championId').limit(1)
			)
			.first();
		const champion = match?.participants[0];
		if (!champion)
			return `${HEADER}\n${name}: no encuentro partidas guardadas con ${scope.championName}${filter === 'todas' ? '' : ` en ${filter}`}.`;
		championId = champion.championId;
	}

	let profileKeys: string[];
	if (queues === null && !role && championId === null) {
		profileKeys = ['all'];
	} else if (queues !== null) {
		profileKeys = queues.map((queueId) =>
			championId !== null && role
				? `role_champion:${queueId}:${role}:${championId}`
				: championId !== null
					? `champion:${queueId}:${championId}`
					: role
						? `role:${queueId}:${role}`
						: `queue:${queueId}`
		);
	} else {
		const behaviorRows = await container.prisma.orm.public.PlayerMatchBehavior.where({
			puuid,
			status: 'available',
			algorithmVersion: BEHAVIOR_ANALYSIS_VERSION
		})
			.with(optionalFilters({ role: role ?? undefined, championId: championId ?? undefined }))
			.orderBy([(behavior) => behavior.gameStartTimestamp.desc(), (behavior) => behavior.matchId.desc()])
			.limit(200)
			.select('queueId')
			.all();
		profileKeys = [
			...new Set(
				behaviorRows.map(({ queueId }) =>
					championId !== null && role
						? `role_champion:${queueId}:${role}:${championId}`
						: championId !== null
							? `champion:${queueId}:${championId}`
							: `role:${queueId}:${role}`
				)
			)
		];
	}
	const scopeLabel = [filter, role, scope.championName].filter(Boolean).join(' · ');
	return `${HEADER}\nPerfil conductual de ${name} (${scopeLabel}):\n${await storedBehaviorProfile(puuid, name, profileKeys)}`;
}

export async function matchHistory(discordId: string, name: string, filter: QueueFilter, count: number): Promise<string> {
	const puuid = await puuidOf(discordId);
	if (!puuid) return NO_ACCOUNT(name);

	const requestedCount = Math.min(500, Math.max(1, Math.floor(count)));
	const rows = await participantRows(puuid, filter, requestedCount);
	if (rows.length === 0) return `${HEADER}\n${name}: no hay partidas guardadas${filter === 'todas' ? '' : ` en ${filter}`}.`;

	const wins = rows.filter((row) => row.win).length;
	const describeRow = (row: Row, index: number) =>
		`${index + 1}. ${date(row.match.gameStartTimestamp)} · ${getQueueLabel(row.match.queueId, row.match.mapId)} · ${row.win ? 'Victoria' : 'Derrota'} · ${row.championName}${row.teamPosition ? ` (${row.teamPosition})` : ''} ${row.kills}/${row.deaths}/${row.assists} (KDA ${kda(row)}) · nivel ${row.champLevel ?? '?'} · ${cs(row)} CS (${csPerMin(row)}/min) · daño ${row.totalDamageDealtToChampions ?? '?'} · visión ${row.visionScore ?? '?'} · curación ${row.totalHeal ?? '?'} · escudos ${row.totalDamageShieldedOnTeammates ?? '?'} · ${minutes(row.match.gameDuration)} min`;
	if (requestedCount > 20) {
		const byChampion = new Map<string, Row[]>();
		for (const row of rows) byChampion.set(row.championName, [...(byChampion.get(row.championName) ?? []), row]);
		const championSummary = [...byChampion.entries()]
			.sort((a, b) => b[1].length - a[1].length)
			.slice(0, 8)
			.map(([champion, games]) => {
				const championWins = games.filter((row) => row.win).length;
				return `${champion} ${games.length} partidas (${pct(championWins, games.length)}, KDA ${average(games.map((row) => (row.kills + row.assists) / Math.max(1, row.deaths))).toFixed(1)})`;
			});
		const summary = [
			`${HEADER}`,
			`${name} — pediste ${requestedCount} partidas${filter === 'todas' ? '' : ` de ${filter}`}; encontré ${rows.length} guardadas (${wins}V ${rows.length - wins}D, ${pct(wins, rows.length)} de victorias).`,
			`Promedios de las ${rows.length}: KDA ${average(rows.map((row) => (row.kills + row.assists) / Math.max(1, row.deaths))).toFixed(1)} · ${average(rows.map((row) => cs(row) / Math.max(1, row.match.gameDuration / 60))).toFixed(1)} CS/min · ${Math.round(average(rows.map((row) => row.totalDamageDealtToChampions ?? 0)))} de daño · visión ${averagePresent(rows.map((row) => row.visionScore))?.toFixed(1) ?? 'sin datos'}.`,
			`Por campeón: ${championSummary.join(' · ') || 'sin datos'}.`,
			'Las 10 más recientes:',
			...rows.slice(0, 10).map(describeRow)
		];
		return summary.join('\n');
	}

	const lines = rows.map(describeRow);
	return `${HEADER}\n${name} — últimas ${rows.length} partidas (${wins}V ${rows.length - wins}D):\n${lines.join('\n')}`;
}

/** Runas guardadas en forma compacta ({p, s, k, x}) a texto. */
async function describePerks(perksJson: string | null, version?: string | null): Promise<string> {
	if (perksJson === null) return 'runas: no guardadas (partida anterior a que el bot las guardara)';
	if (perksJson === '') return 'runas: este modo no tiene';

	try {
		const perks = JSON.parse(perksJson) as { p?: number | null; s?: number | null; k?: number[]; x?: number[] };
		const ids = perks.k ?? [];
		const names = await Promise.all(ids.map(async (id) => (await runeName(id, version)) ?? `runa ${id}`));
		const [primaryTree, secondaryTree] = await Promise.all([runeName(perks.p, version), runeName(perks.s, version)]);
		const primary = names.slice(0, 4).filter(Boolean).join(', ');
		const secondary = names.slice(4, 6).filter(Boolean).join(', ');
		return `runas: ${primaryTree ?? `árbol ${perks.p ?? '?'}`} (${primary || '?'}) + ${secondaryTree ?? `árbol ${perks.s ?? '?'}`} (${secondary || '?'})`;
	} catch {
		return 'runas: no se pudieron leer';
	}
}

async function topItems(rows: Row[]): Promise<string[]> {
	const counts = new Map<number, number>();
	for (const row of rows)
		for (const id of [row.item0, row.item1, row.item2, row.item3, row.item4, row.item5]) if (id) counts.set(id, (counts.get(id) ?? 0) + 1);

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
		return `${HEADER}\n${name} — campeones más jugados (${rows.length} partidas):\n${top.map(([champion, list]) => `- ${champion}: ${list.length} partidas, ${pct(list.filter((row) => row.win).length, list.length)} de victorias, KDA ${average(list.map((row) => (row.kills + row.assists) / Math.max(1, row.deaths))).toFixed(1)}`).join('\n')}`;
	}

	const list = rows.filter((row) => row.championName === championKey);
	if (list.length === 0) return `${HEADER}\n${name} no tiene partidas guardadas con ${championKey}.`;

	const wins = list.filter((row) => row.win).length;
	const [items, keystones] = await Promise.all([topItems(list), topKeystones(list)]);
	const withRunes = list.filter((row) => row.perksJson).length;
	const vision = averagePresent(list.map((row) => row.visionScore));
	const healing = averagePresent(list.map((row) => row.totalHeal));
	const shielding = averagePresent(list.map((row) => row.totalDamageShieldedOnTeammates));
	const crowdControl = averagePresent(list.map((row) => row.timeCCingOthers));
	const timelineRows = (await participantRows(puuid, filter, 30, true)).filter((row) => row.championName === championKey);
	const timelineSamples = timelineRows.flatMap((row) => {
		if (!row.match.timelineJson || row.participantId === null) return [];
		const analysis = analyzeMatchTimeline(row.match.timelineJson, row.participantId, null, new Set(), row.match.gameDuration);
		return analysis ? [{ analysis, win: row.win }] : [];
	});
	const earlyDeathsPerGame = timelineSamples.map(({ analysis }) => analysis.deathTimestamps.filter((timestamp) => timestamp < 10 * 60_000).length);
	const goldAtTen = timelineSamples.map(({ analysis }) => analysis.snapshots.find((snapshot) => snapshot.minute === 10)?.totalGold ?? null);
	const csAtTen = timelineSamples.map(({ analysis }) => analysis.snapshots.find((snapshot) => snapshot.minute === 10)?.cs ?? null);
	const averageGoldAtTen = averagePresent(goldAtTen);
	const averageCsAtTen = averagePresent(csAtTen);
	return [
		`${HEADER}`,
		`${name} con ${championKey}: ${list.length} partidas, ${pct(wins, list.length)} de victorias (${wins}V ${list.length - wins}D).`,
		`Promedios: KDA ${average(list.map((row) => (row.kills + row.assists) / Math.max(1, row.deaths))).toFixed(1)} · ${average(list.map((row) => cs(row) / Math.max(1, row.match.gameDuration / 60))).toFixed(1)} CS/min · ${Math.round(average(list.map((row) => row.totalDamageDealtToChampions ?? 0)))} de daño · ${Math.round(average(list.map((row) => row.goldEarned ?? 0)))} de oro.`,
		`Otros promedios disponibles: visión ${vision?.toFixed(1) ?? 'sin datos'} · curación ${healing?.toFixed(0) ?? 'sin datos'} · escudos a aliados ${shielding?.toFixed(0) ?? 'sin datos'} · CC ${crowdControl?.toFixed(1) ?? 'sin datos'} s.`,
		timelineSamples.length > 0
			? `Patrones de timeline (${timelineSamples.length}/${timelineRows.length} partidas recientes con datos): muertes antes del min 10 ${average(earlyDeathsPerGame).toFixed(2)} por partida · oro al min 10 ${averageGoldAtTen?.toFixed(0) ?? 'sin dato'} · CS al min 10 ${averageCsAtTen?.toFixed(1) ?? 'sin dato'}${timelineSamples.length < 5 ? ' (muestra chica; no alcanza para generalizar)' : ''}.`
			: `Timeline: todavía no hay datos disponibles para las últimas ${timelineRows.length} partidas con ${championKey}.`,
		`Ítems finales más usados: ${items.join(', ') || 'sin datos'}.`,
		withRunes > 0
			? `Runas más usadas (piedra clave): ${keystones.join(', ') || 'sin datos'} (en ${withRunes} partidas con runas guardadas).`
			: 'Runas: todavía no hay partidas con runas guardadas con este campeón.'
	].join('\n');
}

async function recentStats(puuid: string, filter: QueueFilter): Promise<string> {
	const rows = await participantRows(puuid, filter, 30);
	if (rows.length === 0) return 'sin partidas guardadas';

	const wins = rows.filter((row) => row.win).length;
	return `últimas ${rows.length} en ${filter}: ${pct(wins, rows.length)} de victorias, KDA ${average(rows.map((row) => (row.kills + row.assists) / Math.max(1, row.deaths))).toFixed(1)}, ${average(rows.map((row) => cs(row) / Math.max(1, row.match.gameDuration / 60))).toFixed(1)} CS/min, ${Math.round(average(rows.map((row) => row.totalDamageDealtToChampions ?? 0)))} de daño, visión ${averagePresent(rows.map((row) => row.visionScore))?.toFixed(1) ?? 'sin datos'}, curación ${averagePresent(rows.map((row) => row.totalHeal))?.toFixed(0) ?? 'sin datos'}, escudos ${averagePresent(rows.map((row) => row.totalDamageShieldedOnTeammates))?.toFixed(0) ?? 'sin datos'}`;
}

export async function comparePlayers(a: { id: string; name: string }, b: { id: string; name: string }, filter: QueueFilter): Promise<string> {
	const [accountA, accountB] = await Promise.all([puuidOf(a.id), puuidOf(b.id)]);
	const part = async (person: { id: string; name: string }, puuid: string | null) =>
		puuid
			? `${await summarizeMember(person.id, person.name)}\n  Rendimiento reciente → ${await recentStats(puuid, filter)}`
			: NO_ACCOUNT(person.name);
	return `${HEADER}\n${await part(a, accountA)}\n\n${await part(b, accountB)}`;
}

export async function eloEvolution(discordId: string, name: string): Promise<string> {
	const puuid = await puuidOf(discordId);
	if (!puuid) return NO_ACCOUNT(name);

	const queues = [QUEUES.SOLO, QUEUES.FLEX] as const;
	const [histories, finals] = await Promise.all([
		Promise.all(
			queues.map((queue) =>
				container.prisma.orm.public.RankHistory.where({ puuid, queue })
					.orderBy((history) => history.capturedAt.desc())
					.limit(15)
					.all()
			)
		),
		container.prisma.orm.public.SeasonFinal.where({ puuid, queue: QUEUES.SOLO })
			.orderBy((final) => final.season.desc())
			.limit(6)
			.all()
	]);

	if (histories.every((history) => history.length === 0) && finals.length === 0)
		return `${HEADER}\n${name}: todavía no hay historial de rango guardado (se empezó a guardar hace poco).`;

	const lines = [HEADER, `${name} — snapshots de rango (del más nuevo al más viejo):`];
	for (const [index, history] of histories.entries()) {
		if (history.length === 0) continue;
		lines.push(`\n${index === 0 ? 'Solo/Duo' : 'Flex'}:`);
		for (let rowIndex = 0; rowIndex < history.length; rowIndex++) {
			const row = history[rowIndex]!;
			const previous = history[rowIndex + 1];
			const timestamp = row.capturedAt.toLocaleString('es-AR', {
				day: '2-digit',
				month: '2-digit',
				hour: '2-digit',
				minute: '2-digit',
				timeZone: TIME_ZONE
			});
			let delta = '';
			if (previous && previous.season === row.season && row.tier !== 'UNRANKED' && previous.tier !== 'UNRANKED') {
				const previousTime = previous.capturedAt.toLocaleTimeString('es-AR', { hour: '2-digit', minute: '2-digit', timeZone: TIME_ZONE });
				delta =
					row.tier === previous.tier && row.division === previous.division
						? ` (Δ ${row.lp - previous.lp >= 0 ? '+' : ''}${row.lp - previous.lp} LP desde ${previousTime})`
						: ` (antes: ${previous.tier} ${previous.division} ${previous.lp} LP, ${previousTime})`;
			}
			lines.push(
				`- ${timestamp}: ${row.tier === 'UNRANKED' ? 'sin rango' : `${row.tier} ${row.division} ${row.lp} LP`}${delta} (${row.wins}V ${row.losses}D, S${row.season})`
			);
		}
	}
	const closed = finals.filter((row) => row.tier !== 'UNRANKED');
	if (closed.length > 0)
		lines.push(`Rango final de Solo/Duo en seasons cerradas: ${closed.map((row) => `S${row.season} ${row.tier} ${row.division}`).join(' · ')}.`);
	return lines.join('\n');
}

/** Detalle de la N-ésima partida más reciente (1 = la última): ítems, runas, hechizos y el rival de línea. */
export async function matchDetail(discordId: string, name: string, filter: QueueFilter, index: number): Promise<string> {
	const puuid = await puuidOf(discordId);
	if (!puuid) return NO_ACCOUNT(name);

	const rows = await participantRows(puuid, filter, Math.min(20, Math.max(1, index)), true);
	const row = rows[Math.min(rows.length, Math.max(1, index)) - 1];
	if (!row || rows.length < index)
		return `${HEADER}\n${name}: no tengo una partida número ${index} guardada${filter === 'todas' ? '' : ` en ${filter}`}.`;

	const patchVersion = await dataDragonVersionForGame(row.match.gameVersion);
	const items = (
		await Promise.all([row.item0, row.item1, row.item2, row.item3, row.item4, row.item5].map((id) => (id ? itemName(id, patchVersion) : null)))
	).filter(Boolean);
	const spells = [row.summoner1Id, row.summoner2Id].map((id) => (id ? (SPELLS[id] ?? `hechizo ${id}`) : null)).filter(Boolean);
	const participants = await container.prisma.orm.public.MatchParticipant.where({ matchId: row.matchId })
		.select(
			'puuid',
			'participantId',
			'teamId',
			'teamPosition',
			'championName',
			'riotIdGameName',
			'summonerName',
			'kills',
			'deaths',
			'assists',
			'totalMinionsKilled',
			'neutralMinionsKilled',
			'goldEarned'
		)
		.all();
	const opponent =
		row.teamPosition && row.teamId !== null
			? participants.find((participant) => participant.teamPosition === row.teamPosition && participant.teamId !== row.teamId)
			: undefined;

	const lines = [
		HEADER,
		`${name} — partida ${date(row.match.gameStartTimestamp)} · ${getQueueLabel(row.match.queueId, row.match.mapId)} · parche ${row.match.gameVersion?.split('.').slice(0, 2).join('.') ?? '?'} · ${minutes(row.match.gameDuration)} min · ${row.win ? 'VICTORIA' : 'DERROTA'}`,
		...(row.match.rawMatchStatus === 'available'
			? []
			: [
					row.match.rawMatchStatus === 'unavailable'
						? 'Riot no tiene disponible el payload completo de esta partida; los datos que siguen pueden ser los guardados por la versión anterior del bot.'
						: 'El backfill todavía no completó el payload detallado de Riot; estos datos pueden estar incompletos.'
				]),
		`${row.championName}${row.teamPosition ? ` en ${row.teamPosition}` : ''}: ${row.kills}/${row.deaths}/${row.assists} (KDA ${kda(row)}) · nivel ${row.champLevel ?? '?'} · ${cs(row)} CS (${csPerMin(row)}/min) · daño a campeones ${row.totalDamageDealtToChampions ?? '?'} · oro ${row.goldEarned ?? '?'} (gastado ${row.goldSpent ?? '?'}) · visión ${row.visionScore ?? '?'}`,
		`Más estadísticas finales: daño recibido ${row.totalDamageTaken ?? '?'} · curación ${row.totalHeal ?? '?'} · escudos a aliados ${row.totalDamageShieldedOnTeammates ?? '?'} · control de masas ${row.timeCCingOthers ?? '?'} s · tiempo muerto ${row.totalTimeSpentDead ?? '?'} s · daño a objetivos ${row.damageDealtToObjectives ?? '?'} · daño a torres ${row.damageDealtToTurrets ?? '?'}.`,
		`Hechizos: ${spells.join(' + ') || 'sin datos'} · Ítems finales: ${items.join(', ') || 'sin datos'}`,
		await describePerks(row.perksJson, patchVersion)
	];

	if (opponent) {
		const opponentCs = (opponent.totalMinionsKilled ?? 0) + (opponent.neutralMinionsKilled ?? 0);
		lines.push(
			`Rival de línea (${opponent.championName}): ${opponent.kills}/${opponent.deaths}/${opponent.assists} · ${opponentCs} CS · ${opponent.goldEarned ?? '?'} de oro.`
		);
	}

	if (row.match.timelineJson && row.participantId !== null) {
		const teammateIds = new Set(
			participants
				.filter((participant) => participant.teamId === row.teamId && participant.participantId !== null)
				.map((participant) => participant.participantId!)
		);
		const timeline = analyzeMatchTimeline(
			row.match.timelineJson,
			row.participantId,
			opponent?.participantId ?? null,
			teammateIds,
			row.match.gameDuration
		);
		if (!timeline) {
			lines.push('La timeline está guardada, pero no pude interpretar su formato; no inferí eventos.');
		} else {
			const earlyDeaths = timeline.deathTimestamps.filter((timestamp) => timestamp < 10 * 60_000);
			const deathTimes = timeline.deathTimestamps.map(
				(timestamp) => `${Math.floor(timestamp / 60_000)}:${String(Math.floor((timestamp % 60_000) / 1_000)).padStart(2, '0')}`
			);
			lines.push(
				`Timeline comprobable (${timeline.frameCount} frames, ${timeline.eventCount} eventos): muertes ${timeline.deathTimestamps.length}${earlyDeaths.length ? `, ${earlyDeaths.length} antes del min 10` : ''}${deathTimes.length ? ` [${deathTimes.join(', ')}]` : ''}; kills/asistencias registradas ${timeline.kills}/${timeline.assists}${timeline.teamKills > 0 ? ` (${Math.round(((timeline.kills + timeline.assists) / timeline.teamKills) * 100)}% de participación del equipo)` : ''}.`
			);

			for (const snapshot of timeline.snapshots) {
				const enemy = timeline.opponentSnapshots.find((item) => item.minute === snapshot.minute);
				const goldDiff =
					enemy?.totalGold !== null && enemy?.totalGold !== undefined && snapshot.totalGold !== null
						? ` · diferencia de oro vs rival de línea ${snapshot.totalGold - enemy.totalGold >= 0 ? '+' : ''}${snapshot.totalGold - enemy.totalGold}`
						: '';
				lines.push(
					`Min ${snapshot.minute}: ${snapshot.totalGold ?? '?'} de oro, ${snapshot.xp ?? '?'} XP, nivel ${snapshot.level ?? '?'}, ${snapshot.cs ?? '?'} CS${goldDiff}.`
				);
			}

			if (timeline.itemPurchases.length > 0) {
				const purchases = await Promise.all(
					timeline.itemPurchases.map(
						async ({ minute, itemId }) => `min ${minute}: ${(await itemName(itemId, patchVersion)) ?? `ítem #${itemId}`}`
					)
				);
				lines.push(`Compras registradas: ${purchases.join(' · ')}.`);
			}
			if (timeline.wardsPlaced || timeline.wardsKilled)
				lines.push(`Eventos de visión: ${timeline.wardsPlaced} wards colocados y ${timeline.wardsKilled} destruidos.`);
			if (timeline.objectives.length > 0) {
				lines.push(
					`Objetivos atribuidos a jugadores de su equipo: ${timeline.objectives
						.map((event) => `min ${event.minute} ${event.subType ?? event.type}`)
						.join(' · ')}.`
				);
			}
		}
	} else {
		const status = row.match.timelineStatus ?? 'pending';
		lines.push(
			status === 'unavailable'
				? 'Riot no tiene una timeline disponible para esta partida.'
				: 'La timeline todavía está pendiente en el backfill; solo puedo analizar las estadísticas finales por ahora.'
		);
	}

	if (row.match.timelineDataStatus === 'available' && row.participantId !== null) {
		const teammateParticipantIds = participants
			.filter((participant) => participant.teamId === row.teamId && participant.participantId !== null)
			.map((participant) => participant.participantId!);
		const [positions, combatEvents, objectives] = await Promise.all([
			container.prisma.orm.public.MatchTimelinePosition.where({ matchId: row.matchId, puuid })
				.orderBy((position) => position.timestamp.asc())
				.limit(100)
				.select('timestamp', 'x', 'y')
				.all(),
			container.prisma.orm.public.MatchTimelineEvent.where({ matchId: row.matchId, type: 'CHAMPION_KILL' })
				.where((event) =>
					or(
						event.killerPuuid.eq(puuid),
						event.victimPuuid.eq(puuid),
						event.killerId.eq(row.participantId),
						event.victimId.eq(row.participantId)
					)
				)
				.orderBy((event) => event.timestamp.asc())
				.limit(30)
				.select('timestamp', 'killerId', 'killerPuuid', 'victimId', 'victimPuuid', 'x', 'y')
				.all(),
			container.prisma.orm.public.MatchTimelineEvent.where((event) =>
				and(event.matchId.eq(row.matchId), event.type.in(['ELITE_MONSTER_KILL', 'BUILDING_KILL']), event.killerId.in(teammateParticipantIds))
			)
				.orderBy((event) => event.timestamp.asc())
				.limit(15)
				.select('timestamp', 'monsterType', 'monsterSubType', 'buildingType', 'laneType', 'x', 'y')
				.all()
		]);

		const playerName = (puuidValue: string | null, participantId: number | null): string => {
			const participant = participants.find(
				(candidate) =>
					(puuidValue !== null && candidate.puuid === puuidValue) || (participantId !== null && candidate.participantId === participantId)
			);
			return participant?.riotIdGameName ?? participant?.summonerName ?? participant?.championName ?? 'jugador no identificado';
		};

		if (positions.length > 0) {
			const route: string[] = [];
			const zoneCounts = new Map<string, number>();
			for (const point of positions) {
				const zone = locateSummonersRiftZone(row.match.mapId ?? null, point.x, point.y);
				if (!zone) continue;
				zoneCounts.set(zone, (zoneCounts.get(zone) ?? 0) + 1);
				if (route.at(-1)?.endsWith(zone)) continue;
				route.push(`${clock(point.timestamp)} ${zone}`);
			}
			if (route.length > 0) {
				lines.push(
					`Recorrido aproximado (posiciones muestreadas, no una ruta continua): ${route.slice(0, 12).join(' → ')}${route.length > 12 ? ' → …' : ''}.`
				);
				const hotspots = [...zoneCounts.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);
				lines.push(`Más muestras de posición: ${hotspots.map(([zone, count]) => `${zone} (${count})`).join(' · ')}.`);
			} else {
				lines.push('Guardé coordenadas de la partida, pero no hay zonas nombradas disponibles para este mapa.');
			}
		}

		if (combatEvents.length > 0) {
			const events = combatEvents.map((event) => {
				const wasKiller = event.killerPuuid === puuid || event.killerId === row.participantId;
				const otherName = wasKiller ? playerName(event.victimPuuid, event.victimId) : playerName(event.killerPuuid, event.killerId);
				const action = wasKiller ? `eliminó a ${otherName}` : event.killerId === null ? 'murió' : `murió ante ${otherName}`;
				return `${clock(event.timestamp)} ${action} en ${mapLocation(row.match.mapId, event.x, event.y)}`;
			});
			lines.push(
				`Kills/muertes con ubicación de evento: ${events.slice(0, 12).join(' · ')}${events.length > 12 ? ` · y ${events.length - 12} más` : ''}.`
			);
		}

		if (objectives.length > 0) {
			const recordedObjectives = objectives.map((event) => {
				const objective = event.monsterSubType ?? event.monsterType ?? event.buildingType ?? event.laneType ?? 'objetivo';
				return `${clock(event.timestamp)} ${objective.toLowerCase().replaceAll('_', ' ')} en ${mapLocation(row.match.mapId, event.x, event.y)}`;
			});
			lines.push(`Objetivos del equipo con ubicación: ${recordedObjectives.join(' · ')}.`);
		}
	} else if (row.match.timelineStatus === 'available') {
		lines.push('La timeline está descargada, pero todavía se están indexando sus coordenadas y eventos.');
	}

	return lines.join('\n');
}

/** Evidencia compacta para que el modelo construya un análisis táctico sin recibir timelines crudas. */
export async function matchCoachingAnalysis(discordId: string, name: string, filter: QueueFilter, index: number): Promise<string> {
	const puuid = await puuidOf(discordId);
	if (!puuid) return NO_ACCOUNT(name);

	const rows = await participantRows(puuid, filter, Math.min(20, Math.max(1, index)), true);
	const row = rows[Math.min(rows.length, Math.max(1, index)) - 1];
	if (!row || rows.length < index)
		return `${HEADER}\n${name}: no tengo una partida número ${index} guardada${filter === 'todas' ? '' : ` en ${filter}`}.`;

	const intro = `${name} — ${date(row.match.gameStartTimestamp)} · ${getQueueLabel(row.match.queueId, row.match.mapId)} · parche ${row.match.gameVersion?.split('.').slice(0, 2).join('.') ?? '?'} · ${row.win ? 'victoria' : 'derrota'}.`;
	const participants = await container.prisma.orm.public.MatchParticipant.where({ matchId: row.matchId })
		.select(
			'participantId',
			'puuid',
			'teamId',
			'teamPosition',
			'individualPosition',
			'championName',
			'kills',
			'deaths',
			'assists',
			'goldEarned',
			'totalMinionsKilled',
			'neutralMinionsKilled',
			'champLevel',
			'visionScore'
		)
		.all();
	const lobbyHistory = await Promise.all(
		participants.map(async ({ puuid }) => {
			const priorGames = await container.prisma.orm.public.MatchRecord.where((match) =>
				and(
					match.queueId.eq(row.match.queueId),
					match.gameStartTimestamp.lt(row.match.gameStartTimestamp),
					match.participants.some({ puuid })
				)
			)
				.orderBy((match) => match.gameStartTimestamp.desc())
				.limit(20)
				.select('matchId')
				.include('participants', (matchParticipants) => matchParticipants.where({ puuid }).select('win'))
				.all();
			return {
				puuid,
				games: priorGames.length,
				wins: priorGames.reduce((wins, game) => wins + game.participants.filter((participant) => participant.win).length, 0)
			};
		})
	);
	const behavior = await storedMatchBehavior(puuid, row.matchId);
	const profile = await storedBehaviorProfile(puuid, name, [`queue:${row.match.queueId}`]);

	if (row.match.timelineDataStatus !== 'available' || row.participantId === null) {
		const status =
			row.match.timelineStatus === 'unavailable'
				? 'Riot no publicó una timeline para esta partida.'
				: row.match.timelineStatus === 'available'
					? 'La timeline está descargada, pero todavía no se indexó.'
					: 'La timeline sigue pendiente en el backfill.';
		const evidence = buildMatchCoachEvidence({
			mapId: row.match.mapId ?? null,
			durationSeconds: row.match.gameDuration,
			playerPuuid: puuid,
			participants,
			positions: [],
			events: [],
			lobbyHistory
		});
		return `${HEADER}\n${intro}\n${status} No puedo analizar decisiones minuto a minuto sin timeline.\n${evidence}\n\n${behavior}\n\nPerfil longitudinal (contexto adicional, no prueba causalidad):\n${profile}`;
	}

	const [positions, events] = await Promise.all([
		container.prisma.orm.public.MatchTimelinePosition.where({ matchId: row.matchId })
			.orderBy([(position) => position.timestamp.asc(), (position) => position.participantId.asc()])
			.limit(1_000)
			.select('participantId', 'timestamp', 'x', 'y', 'totalGold', 'xp', 'level', 'minionsKilled', 'jungleMinionsKilled')
			.all(),
		container.prisma.orm.public.MatchTimelineEvent.where({ matchId: row.matchId })
			.orderBy((event) => event.timestamp.asc())
			.limit(1_000)
			.select(
				'timestamp',
				'type',
				'teamId',
				'killerId',
				'victimId',
				'assistingParticipantIdsJson',
				'bounty',
				'shutdownBounty',
				'monsterType',
				'monsterSubType',
				'buildingType',
				'laneType',
				'creatorId',
				'x',
				'y'
			)
			.all()
	]);

	const evidence = buildMatchCoachEvidence({
		mapId: row.match.mapId ?? null,
		durationSeconds: row.match.gameDuration,
		playerPuuid: puuid,
		participants,
		positions,
		events,
		lobbyHistory
	});
	return `${HEADER}\n${intro}\n${evidence}\n\n${behavior}\n\nPerfil longitudinal (contexto adicional, no prueba causalidad):\n${profile}`;
}

export function parseFilter(value: unknown, fallback: QueueFilter = 'todas'): QueueFilter {
	return typeof value === 'string' && (QUEUE_FILTERS as readonly string[]).includes(value.toLowerCase())
		? (value.toLowerCase() as QueueFilter)
		: fallback;
}

export { getQueueLabel };
