import { locateSummonersRiftZone } from './map-zones.js';

export const BEHAVIOR_ANALYSIS_VERSION = 1;
export const BEHAVIOR_PROFILE_WINDOWS = [10, 20, 50] as const;

export type BehaviorConfidence = 'baja' | 'media' | 'alta';
export type BehaviorPolarity = 'fortaleza' | 'oportunidad' | 'estilo' | 'contexto';

export interface BehaviorParticipant {
	participantId: number | null;
	puuid: string;
	teamId: number | null;
	championId: number;
	championName: string;
	teamPosition: string | null;
	individualPosition: string | null;
	win: boolean;
	kills: number;
	deaths: number;
	assists: number;
	totalMinionsKilled: number | null;
	neutralMinionsKilled: number | null;
	goldEarned: number | null;
	champExperience: number | null;
	totalDamageDealtToChampions: number | null;
	damageDealtToObjectives: number | null;
	damageDealtToTurrets: number | null;
	totalDamageTaken: number | null;
	damageSelfMitigated: number | null;
	totalHeal: number | null;
	totalDamageShieldedOnTeammates: number | null;
	timeCCingOthers: number | null;
	visionScore: number | null;
	wardsPlaced: number | null;
	wardsKilled: number | null;
}

export interface BehaviorPosition {
	participantId: number;
	timestamp: number;
	x: number;
	y: number;
	totalGold: number | null;
	xp: number | null;
	minionsKilled: number | null;
	jungleMinionsKilled: number | null;
}

export interface BehaviorEvent {
	timestamp: number;
	type: string;
	teamId: number | null;
	killerId: number | null;
	victimId: number | null;
	assistingParticipantIdsJson: string | null;
	shutdownBounty: number | null;
	monsterType: string | null;
	monsterSubType: string | null;
	buildingType: string | null;
	x: number | null;
	y: number | null;
}

export interface BehaviorMatchInput {
	mapId: number | null;
	queueId: number;
	durationSeconds: number;
	playerPuuid: string;
	participants: BehaviorParticipant[];
	positions: BehaviorPosition[];
	events: BehaviorEvent[];
	timelineAvailable: boolean;
}

export interface BehaviorMetrics {
	durationMinutes: number;
	won: boolean;
	killsPer10: number;
	deathsPer10: number;
	assistsPer10: number;
	earlyEngagementsPer10: number | null;
	earlyDeathsPer10: number | null;
	killParticipation: number | null;
	csPerMinute: number | null;
	earlyCsPerMinute: number | null;
	lateCsPerMinute: number | null;
	csRateChange: number | null;
	laneGoldDiff10: number | null;
	laneXpDiff10: number | null;
	laneCsDiff10: number | null;
	laneGoldDiff15: number | null;
	teamGoldDiff10: number | null;
	teamGoldDiff15: number | null;
	aheadAt15: boolean | null;
	teamAheadAt15: boolean | null;
	damageShare: number | null;
	objectiveDamageShare: number | null;
	damagePer10: number | null;
	damageTakenPer10: number | null;
	damageMitigatedPer10: number | null;
	healingPer10: number | null;
	shieldingPer10: number | null;
	crowdControlPer10: number | null;
	visionScorePer10: number | null;
	wardsPlacedPer10: number | null;
	wardsKilledPer10: number | null;
	jungleCsPerMinute: number | null;
	roamSampleShare: number | null;
	mapZoneCount: number | null;
	objectivePresenceShare: number | null;
	objectiveEventsObserved: number;
	shutdownGoldLost: number | null;
	multiEnemyDeathShare: number | null;
	isolatedDeathShare: number | null;
	deathsWhileLaneAhead: number | null;
}

export interface BehaviorPattern {
	id: string;
	label: string;
	polarity: BehaviorPolarity;
	confidence: BehaviorConfidence;
	summary: string;
	evidence: string[];
	sampleSize: number;
}

export interface BehaviorQuality {
	finalStats: boolean;
	timeline: boolean;
	positionSamples: number;
	eventCount: number;
	missingMetrics: string[];
}

export interface PlayerMatchBehaviorAnalysis {
	metrics: BehaviorMetrics;
	patterns: BehaviorPattern[];
	quality: BehaviorQuality;
}

export interface BehaviorSample {
	matchId: string;
	gameStartTimestamp: Date;
	championId: number;
	championName: string;
	metrics: BehaviorMetrics;
}

export interface BehaviorMetricSummary {
	mean: number | null;
	count: number;
}

export interface BehaviorTrend {
	metric: keyof BehaviorMetrics;
	label: string;
	recent: number;
	previous: number;
	delta: number;
	direction: 'sube' | 'baja' | 'estable';
}

export interface BehaviorProfileAnalysis {
	sampleSize: number;
	windowSize: number;
	metrics: Partial<Record<keyof BehaviorMetrics, BehaviorMetricSummary>>;
	patterns: BehaviorPattern[];
	trends: BehaviorTrend[];
}

const MIN_PATTERN_MATCHES = 8;
const EARLY_GAME_MS = 15 * 60_000;
const LONG_SAMPLE_MS = 60_000;
const ISOLATION_DISTANCE = 2_500;

const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
const percent = (value: number): number => Math.round(value * 100);
const average = (values: number[]): number | null => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : null);
const proportion = (count: number, total: number): number | null => (total > 0 ? count / total : null);

export function normalizeBehaviorRole(value: string | null): string | null {
	const role = value?.toUpperCase();
	if (!role) return null;
	if (role === 'MIDDLE' || role === 'MID') return 'MIDDLE';
	if (role === 'BOTTOM' || role === 'BOT' || role === 'ADC') return 'BOTTOM';
	if (role === 'UTILITY' || role === 'SUPPORT' || role === 'SUP') return 'UTILITY';
	return ['TOP', 'JUNGLE'].includes(role) ? role : null;
}

const normalizeRole = normalizeBehaviorRole;

function parseParticipantIds(value: string | null): number[] {
	if (!value) return [];
	try {
		const parsed: unknown = JSON.parse(value);
		return Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === 'number' && Number.isSafeInteger(id)) : [];
	} catch {
		return [];
	}
}

function positionAt(positions: BehaviorPosition[], participantId: number, timestamp: number): BehaviorPosition | null {
	let selected: BehaviorPosition | null = null;
	for (const position of positions) {
		if (position.participantId !== participantId || position.timestamp > timestamp) continue;
		if (!selected || position.timestamp > selected.timestamp) selected = position;
	}
	return selected && timestamp - selected.timestamp <= LONG_SAMPLE_MS ? selected : null;
}

function frameValue(
	positions: BehaviorPosition[],
	participantId: number,
	timestamp: number,
	select: (position: BehaviorPosition) => number | null
): number | null {
	const position = positionAt(positions, participantId, timestamp);
	return position ? select(position) : null;
}

function csAt(positions: BehaviorPosition[], participantId: number, timestamp: number): number | null {
	const position = positionAt(positions, participantId, timestamp);
	if (!position || (position.minionsKilled === null && position.jungleMinionsKilled === null)) return null;
	return (position.minionsKilled ?? 0) + (position.jungleMinionsKilled ?? 0);
}

function csRateInWindow(positions: BehaviorPosition[], participantId: number, start: number, end: number): number | null {
	const startCs = csAt(positions, participantId, start);
	const endCs = csAt(positions, participantId, end);
	if (startCs === null || endCs === null || end <= start) return null;
	return Math.max(0, (endCs - startCs) / ((end - start) / 60_000));
}

function teamGoldAt(participants: BehaviorParticipant[], positions: BehaviorPosition[], teamId: number, timestamp: number): number | null {
	const members = participants.filter((participant) => participant.teamId === teamId && participant.participantId !== null);
	if (members.length !== 5) return null;
	const gold = members.map((member) => frameValue(positions, member.participantId!, timestamp, (frame) => frame.totalGold));
	return gold.every(finite) ? gold.reduce((sum, value) => sum + value, 0) : null;
}

function teamGoldDifference(
	participants: BehaviorParticipant[],
	positions: BehaviorPosition[],
	teamId: number | null,
	timestamp: number
): number | null {
	if (teamId === null) return null;
	const teams = [...new Set(participants.map((participant) => participant.teamId).filter((id): id is number => id !== null))];
	if (teams.length !== 2) return null;
	const own = teamGoldAt(participants, positions, teamId, timestamp);
	const otherTeam = teams.find((id) => id !== teamId);
	const other = otherTeam === undefined ? null : teamGoldAt(participants, positions, otherTeam, timestamp);
	return own === null || other === null ? null : own - other;
}

function roleOpponent(player: BehaviorParticipant, participants: BehaviorParticipant[]): BehaviorParticipant | null {
	const role = normalizeRole(player.teamPosition) ?? normalizeRole(player.individualPosition);
	if (!role || player.teamId === null) return null;
	return (
		participants.find(
			(participant) =>
				participant.teamId !== null &&
				participant.teamId !== player.teamId &&
				(normalizeRole(participant.teamPosition) ?? normalizeRole(participant.individualPosition)) === role
		) ?? null
	);
}

function deathContext(
	event: BehaviorEvent,
	player: BehaviorParticipant,
	participants: BehaviorParticipant[],
	positions: BehaviorPosition[],
	mapId: number | null
): { multiEnemy: boolean; isolated: boolean | null; ahead: boolean | null } {
	const contributorIds = [...new Set([event.killerId, ...parseParticipantIds(event.assistingParticipantIdsJson)].filter(finite))];
	const byId = new Map(
		participants.filter((participant) => participant.participantId !== null).map((participant) => [participant.participantId!, participant])
	);
	const enemies = contributorIds.filter((id) => byId.get(id)?.teamId !== undefined && byId.get(id)?.teamId !== player.teamId);
	let isolated: boolean | null = null;
	if (mapId === 11 && player.participantId !== null) {
		const atDeath = positionAt(positions, player.participantId, event.timestamp);
		if (atDeath) {
			const nearbyAllies = participants
				.filter(
					(participant) =>
						participant.teamId === player.teamId &&
						participant.participantId !== null &&
						participant.participantId !== player.participantId
				)
				.map((participant) => positionAt(positions, participant.participantId!, atDeath.timestamp))
				.filter((position): position is BehaviorPosition => position !== null)
				.some((position) => Math.hypot(position.x - atDeath.x, position.y - atDeath.y) <= ISOLATION_DISTANCE);
			isolated = !nearbyAllies;
		}
	}
	const opponent = roleOpponent(player, participants);
	let ahead: boolean | null = null;
	if (opponent?.participantId !== null && opponent?.participantId !== undefined && player.participantId !== null) {
		const ownGold = frameValue(positions, player.participantId, event.timestamp, (position) => position.totalGold);
		const rivalGold = frameValue(positions, opponent.participantId, event.timestamp, (position) => position.totalGold);
		if (ownGold !== null && rivalGold !== null) ahead = ownGold > rivalGold;
	}
	return { multiEnemy: enemies.length >= 3, isolated, ahead };
}

function mapZoneCount(mapId: number | null, positions: BehaviorPosition[], participantId: number | null): number | null {
	if (mapId !== 11 || participantId === null) return null;
	const zones = new Set(
		positions
			.filter((position) => position.participantId === participantId)
			.map((position) => locateSummonersRiftZone(mapId, position.x, position.y))
			.filter((zone): zone is string => zone !== null)
	);
	return zones.size;
}

function earlyRoamSampleShare(
	mapId: number | null,
	positions: BehaviorPosition[],
	player: BehaviorParticipant,
	durationSeconds: number
): number | null {
	if (mapId !== 11 || player.participantId === null) return null;
	const role = normalizeRole(player.teamPosition) ?? normalizeRole(player.individualPosition);
	const lane = role === 'TOP' ? 'top' : role === 'MIDDLE' ? 'mid' : role === 'BOTTOM' || role === 'UTILITY' ? 'bot' : null;
	if (!lane) return null;
	const earlySamples = positions.filter(
		(position) =>
			position.participantId === player.participantId &&
			position.timestamp >= 8 * 60_000 &&
			position.timestamp <= Math.min(15 * 60_000, durationSeconds * 1_000)
	);
	const knownZones = earlySamples
		.map((position) => locateSummonersRiftZone(mapId, position.x, position.y))
		.filter((zone): zone is string => zone !== null && zone !== 'base azul' && zone !== 'base roja');
	if (knownZones.length === 0) return null;
	return knownZones.filter((zone) => zone !== lane).length / knownZones.length;
}

function objectivePresence(
	mapId: number | null,
	player: BehaviorParticipant,
	positions: BehaviorPosition[],
	events: BehaviorEvent[]
): { share: number | null; count: number } {
	if (mapId !== 11 || player.participantId === null || player.teamId === null) return { share: null, count: 0 };
	const objectives = events.filter(
		(event) =>
			event.teamId === player.teamId &&
			(event.type === 'ELITE_MONSTER_KILL' || event.type === 'BUILDING_KILL') &&
			event.x !== null &&
			event.y !== null
	);
	if (objectives.length === 0) return { share: null, count: 0 };
	const nearby = objectives.filter((event) => {
		const position = positionAt(positions, player.participantId!, event.timestamp);
		return position !== null && Math.hypot(position.x - event.x!, position.y - event.y!) <= 3_000;
	}).length;
	return { share: nearby / objectives.length, count: objectives.length };
}

function metricMean(samples: BehaviorMetrics[], metric: keyof BehaviorMetrics): BehaviorMetricSummary {
	const values = samples.map((sample) => sample[metric]).filter(finite);
	return { mean: average(values), count: values.length };
}

function confidenceFor(sampleSize: number): BehaviorConfidence {
	return sampleSize >= 30 ? 'alta' : sampleSize >= 15 ? 'media' : 'baja';
}

function addPattern(patterns: BehaviorPattern[], pattern: Omit<BehaviorPattern, 'confidence' | 'sampleSize'>, sampleSize: number): void {
	patterns.push({ ...pattern, confidence: confidenceFor(sampleSize), sampleSize });
}

export function analyzePlayerMatchBehavior(input: BehaviorMatchInput): PlayerMatchBehaviorAnalysis {
	const player = input.participants.find((participant) => participant.puuid === input.playerPuuid);
	if (!player) throw new Error(`Player ${input.playerPuuid} is not present in match participants.`);
	const durationMinutes = Math.max(input.durationSeconds / 60, 1);
	const opponent = roleOpponent(player, input.participants);
	const positions = [...input.positions].sort((a, b) => a.timestamp - b.timestamp);
	const events = input.events;
	const playerId = player.participantId;
	const teamIds = new Map(
		input.participants
			.filter((participant) => participant.participantId !== null)
			.map((participant) => [participant.participantId!, participant.teamId])
	);
	const teamKills = input.timelineAvailable
		? events.filter((event) => event.type === 'CHAMPION_KILL' && event.killerId !== null && teamIds.get(event.killerId) === player.teamId)
		: [];
	const playerCombatEvents = input.timelineAvailable
		? events.filter(
				(event) =>
					event.type === 'CHAMPION_KILL' &&
					playerId !== null &&
					(event.killerId === playerId || parseParticipantIds(event.assistingParticipantIdsJson).includes(playerId))
			)
		: [];
	const earlyEngagements = playerCombatEvents.filter((event) => event.timestamp <= EARLY_GAME_MS).length;
	const playerDeaths = input.timelineAvailable
		? events.filter((event) => event.type === 'CHAMPION_KILL' && playerId !== null && event.victimId === playerId)
		: [];
	const earlyDeaths = playerDeaths.filter((event) => event.timestamp <= EARLY_GAME_MS).length;
	const contexts = playerDeaths.map((event) => deathContext(event, player, input.participants, positions, input.mapId));
	const measuredIsolation = contexts.filter((context) => context.isolated !== null);
	const observedObjectives = objectivePresence(input.mapId, player, positions, events);
	const gameEndMs = input.durationSeconds * 1_000;
	const earlyCsPerMinute = playerId === null ? null : csRateInWindow(positions, playerId, 0, Math.min(10 * 60_000, gameEndMs));
	const lateCsPerMinute =
		playerId === null || input.durationSeconds <= 10 * 60 ? null : csRateInWindow(positions, playerId, 10 * 60_000, gameEndMs);
	const at10 = playerId === null ? null : positionAt(positions, playerId, 10 * 60_000);
	const at15 = playerId === null ? null : positionAt(positions, playerId, 15 * 60_000);
	const opponentAt10 =
		opponent?.participantId === null || opponent?.participantId === undefined ? null : positionAt(positions, opponent.participantId, 10 * 60_000);
	const opponentAt15 =
		opponent?.participantId === null || opponent?.participantId === undefined ? null : positionAt(positions, opponent.participantId, 15 * 60_000);
	const goldDiffAt10 =
		at10?.totalGold !== null && at10?.totalGold !== undefined && opponentAt10?.totalGold !== null && opponentAt10?.totalGold !== undefined
			? at10.totalGold - opponentAt10.totalGold
			: null;
	const xpDiffAt10 =
		at10?.xp !== null && at10?.xp !== undefined && opponentAt10?.xp !== null && opponentAt10?.xp !== undefined ? at10.xp - opponentAt10.xp : null;
	const csAt10 = at10 ? (at10.minionsKilled ?? 0) + (at10.jungleMinionsKilled ?? 0) : null;
	const opponentCsAt10 = opponentAt10 ? (opponentAt10.minionsKilled ?? 0) + (opponentAt10.jungleMinionsKilled ?? 0) : null;
	const goldDiffAt15 =
		at15?.totalGold !== null && at15?.totalGold !== undefined && opponentAt15?.totalGold !== null && opponentAt15?.totalGold !== undefined
			? at15.totalGold - opponentAt15.totalGold
			: null;
	const teamGoldAt10 = teamGoldDifference(input.participants, positions, player.teamId, 10 * 60_000);
	const teamGoldAt15 = teamGoldDifference(input.participants, positions, player.teamId, 15 * 60_000);
	const ownTeam = input.participants.filter((participant) => participant.teamId === player.teamId);
	const sumNullable = (values: Array<number | null>): number | null =>
		values.every(finite) ? values.reduce((sum, value) => sum + value, 0) : null;
	const teamDamage = sumNullable(ownTeam.map((participant) => participant.totalDamageDealtToChampions));
	const teamObjectiveDamage = sumNullable(ownTeam.map((participant) => participant.damageDealtToObjectives));
	const playerKillsAndAssists = playerCombatEvents.length;
	const metrics: BehaviorMetrics = {
		durationMinutes,
		won: player.win,
		killsPer10: (player.kills / durationMinutes) * 10,
		deathsPer10: (player.deaths / durationMinutes) * 10,
		assistsPer10: (player.assists / durationMinutes) * 10,
		earlyEngagementsPer10: input.timelineAvailable ? (earlyEngagements / 15) * 10 : null,
		earlyDeathsPer10: input.timelineAvailable ? (earlyDeaths / 15) * 10 : null,
		killParticipation: input.timelineAvailable ? proportion(playerKillsAndAssists, teamKills.length) : null,
		csPerMinute:
			player.totalMinionsKilled === null && player.neutralMinionsKilled === null
				? null
				: ((player.totalMinionsKilled ?? 0) + (player.neutralMinionsKilled ?? 0)) / durationMinutes,
		earlyCsPerMinute,
		lateCsPerMinute,
		csRateChange: earlyCsPerMinute === null || lateCsPerMinute === null ? null : lateCsPerMinute - earlyCsPerMinute,
		laneGoldDiff10: goldDiffAt10,
		laneXpDiff10: xpDiffAt10,
		laneCsDiff10: csAt10 === null || opponentCsAt10 === null ? null : csAt10 - opponentCsAt10,
		laneGoldDiff15: goldDiffAt15,
		teamGoldDiff10: teamGoldAt10,
		teamGoldDiff15: teamGoldAt15,
		aheadAt15: goldDiffAt15 === null ? null : goldDiffAt15 > 0,
		teamAheadAt15: teamGoldAt15 === null ? null : teamGoldAt15 > 0,
		damageShare:
			teamDamage === null || teamDamage <= 0 || player.totalDamageDealtToChampions === null
				? null
				: player.totalDamageDealtToChampions / teamDamage,
		objectiveDamageShare:
			teamObjectiveDamage === null || teamObjectiveDamage <= 0 || player.damageDealtToObjectives === null
				? null
				: player.damageDealtToObjectives / teamObjectiveDamage,
		damagePer10: player.totalDamageDealtToChampions === null ? null : (player.totalDamageDealtToChampions / durationMinutes) * 10,
		damageTakenPer10: player.totalDamageTaken === null ? null : (player.totalDamageTaken / durationMinutes) * 10,
		damageMitigatedPer10: player.damageSelfMitigated === null ? null : (player.damageSelfMitigated / durationMinutes) * 10,
		healingPer10: player.totalHeal === null ? null : (player.totalHeal / durationMinutes) * 10,
		shieldingPer10: player.totalDamageShieldedOnTeammates === null ? null : (player.totalDamageShieldedOnTeammates / durationMinutes) * 10,
		crowdControlPer10: player.timeCCingOthers === null ? null : (player.timeCCingOthers / durationMinutes) * 10,
		visionScorePer10: player.visionScore === null ? null : (player.visionScore / durationMinutes) * 10,
		wardsPlacedPer10: player.wardsPlaced === null ? null : (player.wardsPlaced / durationMinutes) * 10,
		wardsKilledPer10: player.wardsKilled === null ? null : (player.wardsKilled / durationMinutes) * 10,
		jungleCsPerMinute:
			normalizeRole(player.teamPosition) === 'JUNGLE' || normalizeRole(player.individualPosition) === 'JUNGLE'
				? (player.neutralMinionsKilled ?? 0) / durationMinutes
				: null,
		roamSampleShare: earlyRoamSampleShare(input.mapId, positions, player, input.durationSeconds),
		mapZoneCount: mapZoneCount(input.mapId, positions, playerId),
		objectivePresenceShare: input.timelineAvailable ? observedObjectives.share : null,
		objectiveEventsObserved: input.timelineAvailable ? observedObjectives.count : 0,
		shutdownGoldLost: input.timelineAvailable ? playerDeaths.reduce((sum, event) => sum + (event.shutdownBounty ?? 0), 0) : null,
		multiEnemyDeathShare: input.timelineAvailable
			? proportion(contexts.filter((context) => context.multiEnemy).length, playerDeaths.length)
			: null,
		isolatedDeathShare: input.timelineAvailable
			? proportion(measuredIsolation.filter((context) => context.isolated).length, measuredIsolation.length)
			: null,
		deathsWhileLaneAhead: input.timelineAvailable ? contexts.filter((context) => context.ahead === true).length : null
	};
	const patterns = extractSingleMatchPatterns(metrics);
	const missingMetrics = Object.entries(metrics)
		.filter(([, value]) => value === null)
		.map(([key]) => key);
	return {
		metrics,
		patterns,
		quality: {
			finalStats: true,
			timeline: input.timelineAvailable,
			positionSamples: input.timelineAvailable ? positions.filter((position) => position.participantId === playerId).length : 0,
			eventCount: input.timelineAvailable ? events.length : 0,
			missingMetrics
		}
	};
}

function extractSingleMatchPatterns(metrics: BehaviorMetrics): BehaviorPattern[] {
	const patterns: BehaviorPattern[] = [];
	if ((metrics.earlyEngagementsPer10 ?? 0) >= 1) {
		addPattern(
			patterns,
			{
				id: 'early_fight_involvement',
				label: 'Alta participación temprana en peleas',
				polarity: 'estilo',
				summary: 'Tuvo varias participaciones registradas en peleas durante los primeros 15 minutos.',
				evidence: [`${metrics.earlyEngagementsPer10!.toFixed(1)} participaciones por 10 min proyectadas en fase temprana`]
			},
			1
		);
	}
	if ((metrics.earlyDeathsPer10 ?? 0) >= 0.7) {
		addPattern(
			patterns,
			{
				id: 'early_death_observation',
				label: 'Muertes tempranas observadas',
				polarity: 'oportunidad',
				summary: 'Hubo más de una muerte temprana; conviene revisar la secuencia y el estado de línea antes de atribuir la causa.',
				evidence: [`${metrics.earlyDeathsPer10!.toFixed(1)} muertes por 10 min proyectadas en los primeros 15 minutos`]
			},
			1
		);
	}
	if ((metrics.csRateChange ?? 0) <= -2) {
		addPattern(
			patterns,
			{
				id: 'farm_rate_drop_observation',
				label: 'Baja el ritmo de farmeo',
				polarity: 'oportunidad',
				summary:
					'El CS por minuto cayó entre los tramos medibles; la timeline no explica por sí sola si fue por rotaciones, peleas u otra causa.',
				evidence: [`cambio de ${metrics.csRateChange!.toFixed(1)} CS/min entre los tramos temprano y tardío`]
			},
			1
		);
	}
	if (metrics.aheadAt15 === true && !metrics.won) {
		addPattern(
			patterns,
			{
				id: 'lane_lead_match_loss',
				label: 'Ventaja individual sin victoria',
				polarity: 'contexto',
				summary:
					'Llegó al minuto 15 con más oro que su rival de rol y la partida terminó en derrota; no prueba que el jugador causara el resultado.',
				evidence: [`ventaja de ${metrics.laneGoldDiff15} oro frente al rival de rol al minuto 15`]
			},
			1
		);
	}
	if ((metrics.killParticipation ?? 0) >= 0.7) {
		addPattern(
			patterns,
			{
				id: 'high_match_kill_participation',
				label: 'Alta participación en kills',
				polarity: 'fortaleza',
				summary: 'Participó en una parte alta de las kills registradas de su equipo.',
				evidence: [`${percent(metrics.killParticipation!)}% de participación en kills`]
			},
			1
		);
	}
	if (metrics.shutdownGoldLost !== null && metrics.shutdownGoldLost > 0) {
		addPattern(
			patterns,
			{
				id: 'shutdown_gold_lost',
				label: 'Shutdown entregado',
				polarity: 'contexto',
				summary: 'Riot registró oro de shutdown al morir; revisar ventaja, ubicación y cantidad de rivales antes de juzgar la decisión.',
				evidence: [`${metrics.shutdownGoldLost} de oro de shutdown perdido`]
			},
			1
		);
	}
	return patterns;
}

const TREND_METRICS: Array<{ metric: keyof BehaviorMetrics; label: string }> = [
	{ metric: 'deathsPer10', label: 'muertes por 10 min' },
	{ metric: 'earlyEngagementsPer10', label: 'participación temprana en peleas' },
	{ metric: 'csPerMinute', label: 'CS por minuto' },
	{ metric: 'laneGoldDiff10', label: 'diferencia de oro al minuto 10' },
	{ metric: 'killParticipation', label: 'participación en kills' },
	{ metric: 'visionScorePer10', label: 'visión por 10 min' },
	{ metric: 'damageShare', label: 'porción del daño del equipo' },
	{ metric: 'objectivePresenceShare', label: 'presencia cerca de objetivos' }
];

export function summarizeBehaviorProfile(input: BehaviorSample[], windowSize: number, profileKey: string): BehaviorProfileAnalysis {
	const samples = input.slice(0, windowSize);
	const metrics = {} as BehaviorProfileAnalysis['metrics'];
	const metricKeys = Object.keys(samples[0]?.metrics ?? {}) as Array<keyof BehaviorMetrics>;
	for (const key of metricKeys)
		metrics[key] = metricMean(
			samples.map((sample) => sample.metrics),
			key
		);

	const patterns: BehaviorPattern[] = [];
	if (samples.length >= MIN_PATTERN_MATCHES) {
		const getValues = (key: keyof BehaviorMetrics) => samples.map((sample) => sample.metrics[key]).filter(finite);
		const recurringRate = (
			predicate: (sample: BehaviorMetrics) => boolean,
			eligible: BehaviorMetrics[] = samples.map((sample) => sample.metrics)
		) => proportion(eligible.filter(predicate).length, eligible.length) ?? 0;
		const roles = samples.map((sample) => sample.metrics);
		const mean = (key: keyof BehaviorMetrics) => average(getValues(key));
		const metricSampleSize = (key: keyof BehaviorMetrics) => getValues(key).length;
		const hasMetricSample = (key: keyof BehaviorMetrics) => metricSampleSize(key) >= MIN_PATTERN_MATCHES;
		const earlyCombat = mean('earlyEngagementsPer10');
		const earlyDeaths = mean('earlyDeathsPer10');
		const deathsPer10 = mean('deathsPer10');
		const csChange = mean('csRateChange');
		const cs = mean('csPerMinute');
		const kp = mean('killParticipation');
		const damageShare = mean('damageShare');
		const laneGold = mean('laneGoldDiff10');
		const laneCs = mean('laneCsDiff10');
		const roamShare = mean('roamSampleShare');
		const objectivePresence = mean('objectivePresenceShare');
		const wardsPer10 = mean('wardsPlacedPer10');
		const wardsKilledPer10 = mean('wardsKilledPer10');
		const shutdownLoss = mean('shutdownGoldLost');
		const multiEnemyDeaths = mean('multiEnemyDeathShare');
		const isolatedDeaths = mean('isolatedDeathShare');
		const leadGames = roles.filter((sample) => sample.teamAheadAt15 === true);
		const behindGames = roles.filter((sample) => sample.teamAheadAt15 === false);
		const leadConversion = proportion(leadGames.filter((sample) => sample.won).length, leadGames.length);
		const comebackRate = proportion(behindGames.filter((sample) => sample.won).length, behindGames.length);
		const validEarlySamples = roles.filter((sample) => sample.earlyEngagementsPer10 !== null);
		const validCsChangeSamples = roles.filter((sample) => sample.csRateChange !== null);
		const laneSamples = roles.filter((sample) => sample.laneGoldDiff10 !== null && sample.laneCsDiff10 !== null);
		const validObjectiveSamples = roles.filter((sample) => sample.objectivePresenceShare !== null);
		const validShutdownSamples = roles.filter((sample) => sample.shutdownGoldLost !== null);
		const sampleEvidence = [`basado en ${samples.length} partidas guardadas de ${profileKey}`];

		if (hasMetricSample('earlyEngagementsPer10') && earlyCombat !== null && earlyCombat >= 0.9) {
			addPattern(
				patterns,
				{
					id: 'aggressive_early_style',
					label: 'Estilo de pelea temprano agresivo',
					polarity: 'estilo',
					summary:
						'Suele involucrarse pronto en intercambios y peleas; mirá junto con sus muertes tempranas para distinguir presión de sobreexposición.',
					evidence: [`${earlyCombat.toFixed(2)} participaciones tempranas por 10 min en promedio`, ...sampleEvidence]
				},
				metricSampleSize('earlyEngagementsPer10')
			);
		} else if (
			hasMetricSample('earlyEngagementsPer10') &&
			hasMetricSample('earlyDeathsPer10') &&
			hasMetricSample('csPerMinute') &&
			earlyCombat !== null &&
			earlyCombat <= 0.3 &&
			(cs ?? 0) >= 4.5 &&
			(earlyDeaths ?? 1) <= 0.3
		) {
			addPattern(
				patterns,
				{
					id: 'low_exposure_lane_style',
					label: 'Línea de baja exposición temprana',
					polarity: 'estilo',
					summary:
						'Suele priorizar una fase temprana de menor exposición a peleas, con actividad de farmeo; no equivale por sí solo a pasividad.',
					evidence: [`${earlyCombat.toFixed(2)} participaciones tempranas/10 min`, `${cs!.toFixed(1)} CS/min promedio`, ...sampleEvidence]
				},
				Math.min(metricSampleSize('earlyEngagementsPer10'), metricSampleSize('earlyDeathsPer10'), metricSampleSize('csPerMinute'))
			);
		}
		if (
			validEarlySamples.length >= MIN_PATTERN_MATCHES &&
			earlyDeaths !== null &&
			earlyDeaths >= 0.5 &&
			recurringRate((sample) => (sample.earlyDeathsPer10 ?? 0) >= 0.5, validEarlySamples) >= 0.5
		) {
			addPattern(
				patterns,
				{
					id: 'recurring_early_deaths',
					label: 'Muertes tempranas recurrentes',
					polarity: 'oportunidad',
					summary: 'Se repiten muertes antes del minuto 15; conviene revisar por separado matchup, ubicación y número de rivales.',
					evidence: [`${earlyDeaths.toFixed(2)} muertes tempranas por 10 min en promedio`, ...sampleEvidence]
				},
				Math.min(samples.length, validEarlySamples.length)
			);
		}
		if (deathsPer10 !== null && deathsPer10 >= 2.2) {
			addPattern(
				patterns,
				{
					id: 'high_death_frequency',
					label: 'Frecuencia alta de muertes',
					polarity: 'oportunidad',
					summary: 'La tasa de muertes por duración es elevada en esta muestra; el contexto de cada muerte sigue importando.',
					evidence: [`${deathsPer10.toFixed(2)} muertes por 10 min`, ...sampleEvidence]
				},
				samples.length
			);
		}
		if (
			validCsChangeSamples.length >= MIN_PATTERN_MATCHES &&
			csChange !== null &&
			csChange <= -1.5 &&
			recurringRate((sample) => sample.csRateChange !== null && sample.csRateChange <= -1.5, validCsChangeSamples) >= 0.5
		) {
			addPattern(
				patterns,
				{
					id: 'farm_rate_falloff',
					label: 'El ritmo de farmeo cae con la partida',
					polarity: 'oportunidad',
					summary:
						'En varias partidas el CS/min medible del tramo tardío cae frente al temprano; revisar si coincide con rotaciones, peleas o tiempo muerto.',
					evidence: [`cambio medio de ${csChange.toFixed(2)} CS/min`, ...sampleEvidence]
				},
				validCsChangeSamples.length
			);
		} else if (validCsChangeSamples.length >= MIN_PATTERN_MATCHES && csChange !== null && csChange >= -0.5) {
			addPattern(
				patterns,
				{
					id: 'farm_rate_consistency',
					label: 'Mantiene el ritmo de farmeo',
					polarity: 'fortaleza',
					summary: 'Suele sostener su ritmo de CS entre los tramos temprano y tardío medibles.',
					evidence: [`cambio medio de ${csChange.toFixed(2)} CS/min`, ...sampleEvidence]
				},
				validCsChangeSamples.length
			);
		}
		if (
			laneSamples.length >= MIN_PATTERN_MATCHES &&
			laneGold !== null &&
			laneCs !== null &&
			laneGold >= 250 &&
			laneCs >= 0 &&
			recurringRate((sample) => (sample.laneGoldDiff10 ?? -Infinity) >= 250, laneSamples) >= 0.6
		) {
			addPattern(
				patterns,
				{
					id: 'lane_advantage_pattern',
					label: 'Suele construir ventaja en línea',
					polarity: 'fortaleza',
					summary: 'Frecuentemente llega al minuto 10 con ventaja de oro frente al rival de rol y sin déficit de CS.',
					evidence: [
						`${Math.round(laneGold)} oro de ventaja media al minuto 10`,
						`${laneCs.toFixed(1)} CS de diferencia media`,
						...sampleEvidence
					]
				},
				laneSamples.length
			);
		} else if (
			laneSamples.length >= MIN_PATTERN_MATCHES &&
			laneGold !== null &&
			laneCs !== null &&
			laneGold <= -250 &&
			laneCs < 0 &&
			recurringRate((sample) => (sample.laneGoldDiff10 ?? Infinity) <= -250, laneSamples) >= 0.6
		) {
			addPattern(
				patterns,
				{
					id: 'lane_deficit_pattern',
					label: 'Le cuesta construir ventaja en línea',
					polarity: 'oportunidad',
					summary: 'En esta muestra suele llegar al minuto 10 por detrás del rival de rol en oro y CS; no identifica por sí sola la causa.',
					evidence: [
						`${Math.round(laneGold)} oro de diferencia media al minuto 10`,
						`${laneCs.toFixed(1)} CS de diferencia media`,
						...sampleEvidence
					]
				},
				laneSamples.length
			);
		}
		if (hasMetricSample('killParticipation') && kp !== null && kp >= 0.7) {
			addPattern(
				patterns,
				{
					id: 'teamfight_core',
					label: 'Alta participación en peleas',
					polarity: 'fortaleza',
					summary: 'Suele estar involucrado en una proporción alta de las kills de su equipo.',
					evidence: [`${percent(kp)}% de kill participation promedio`, ...sampleEvidence]
				},
				metricSampleSize('killParticipation')
			);
		} else if (hasMetricSample('killParticipation') && kp !== null && kp < 0.35) {
			addPattern(
				patterns,
				{
					id: 'low_teamfight_involvement',
					label: 'Baja participación registrada en peleas',
					polarity: 'oportunidad',
					summary:
						'Aparece en una proporción baja de las kills del equipo; conviene contrastarlo con rol, splitpush, objetivos y disponibilidad de timeline.',
					evidence: [`${percent(kp)}% de kill participation promedio`, ...sampleEvidence]
				},
				metricSampleSize('killParticipation')
			);
		}
		if (
			hasMetricSample('damageShare') &&
			hasMetricSample('killParticipation') &&
			damageShare !== null &&
			damageShare >= 0.25 &&
			(kp ?? 0) >= 0.6
		) {
			addPattern(
				patterns,
				{
					id: 'high_carry_influence',
					label: 'Aporta una parte alta del daño y las kills',
					polarity: 'fortaleza',
					summary:
						'Sus datos muestran presencia ofensiva recurrente; es un indicador de impacto observado, no una puntuación de habilidad.',
					evidence: [`${percent(damageShare)}% del daño del equipo`, `${percent(kp!)}% de kill participation`, ...sampleEvidence]
				},
				Math.min(metricSampleSize('damageShare'), metricSampleSize('killParticipation'))
			);
		}
		if (hasMetricSample('roamSampleShare') && roamShare !== null && roamShare >= 0.3) {
			addPattern(
				patterns,
				{
					id: 'map_rotation_tendency',
					label: 'Presencia frecuente fuera de su línea',
					polarity: 'estilo',
					summary:
						'Las posiciones muestreadas muestran presencia frecuente fuera de la zona de línea asignada entre los minutos 8 y 15; no prueban intención ni que cada rotación haya sido buena.',
					evidence: [`${percent(roamShare)}% de muestras tempranas fuera de línea`, ...sampleEvidence]
				},
				metricSampleSize('roamSampleShare')
			);
		}
		if (
			validObjectiveSamples.length >= MIN_PATTERN_MATCHES &&
			objectivePresence !== null &&
			objectivePresence >= 0.5 &&
			samples.reduce((sum, sample) => sum + sample.metrics.objectiveEventsObserved, 0) >= 5
		) {
			addPattern(
				patterns,
				{
					id: 'objective_area_presence',
					label: 'Suele estar cerca de objetivos del equipo',
					polarity: 'fortaleza',
					summary: 'Las posiciones próximas a objetivos del equipo aparecen con frecuencia; proximidad no demuestra participación directa.',
					evidence: [
						`${percent(objectivePresence)}% de presencia estimada cerca de objetivos`,
						`${samples.reduce((sum, sample) => sum + sample.metrics.objectiveEventsObserved, 0)} eventos observados`,
						...sampleEvidence
					]
				},
				validObjectiveSamples.length
			);
		}
		const profileParts = profileKey.split(':');
		const role = profileKey.startsWith('role_champion:') ? profileParts.at(-2) : profileKey.startsWith('role:') ? profileParts.at(-1) : null;
		const wardThreshold = role === 'UTILITY' ? 2 : 0.8;
		if (hasMetricSample('wardsPlacedPer10') && wardsPer10 !== null && wardsPer10 >= wardThreshold) {
			addPattern(
				patterns,
				{
					id: 'vision_activity',
					label: 'Actividad de visión sostenida',
					polarity: 'fortaleza',
					summary: 'Mantiene una cantidad recurrente de wards por duración; el puntaje no representa por sí solo la calidad de cada ward.',
					evidence: [`${wardsPer10.toFixed(2)} wards colocados por 10 min`, ...sampleEvidence]
				},
				metricSampleSize('wardsPlacedPer10')
			);
		}
		if (hasMetricSample('wardsKilledPer10') && wardsKilledPer10 !== null && wardsKilledPer10 >= 0.4) {
			addPattern(
				patterns,
				{
					id: 'vision_denial',
					label: 'Contribuye a negar visión',
					polarity: 'fortaleza',
					summary: 'Destruye wards con frecuencia en relación con la duración de la partida.',
					evidence: [`${wardsKilledPer10.toFixed(2)} wards destruidos por 10 min`, ...sampleEvidence]
				},
				metricSampleSize('wardsKilledPer10')
			);
		}
		if (
			validShutdownSamples.length >= MIN_PATTERN_MATCHES &&
			shutdownLoss !== null &&
			shutdownLoss >= 150 &&
			recurringRate((sample) => (sample.shutdownGoldLost ?? 0) > 0, validShutdownSamples) >= 0.25
		) {
			addPattern(
				patterns,
				{
					id: 'shutdown_exposure',
					label: 'Muertes que entregan shutdown',
					polarity: 'contexto',
					summary:
						'Algunas muertes entregan recompensas de shutdown; hay que revisar la ventaja y el contexto antes de atribuirlo a una mala decisión.',
					evidence: [`${Math.round(shutdownLoss)} oro de shutdown perdido en promedio por partida`, ...sampleEvidence]
				},
				validShutdownSamples.length
			);
		}
		if (hasMetricSample('multiEnemyDeathShare') && multiEnemyDeaths !== null && multiEnemyDeaths >= 0.5) {
			addPattern(
				patterns,
				{
					id: 'multi_enemy_death_context',
					label: 'Varias muertes ocurren ante superioridad rival',
					polarity: 'contexto',
					summary:
						'Una parte alta de las muertes registradas incluye al menos tres rivales como killer/asistentes; el dato describe contexto, no culpa.',
					evidence: [`${percent(multiEnemyDeaths)}% de muertes con 3+ rivales involucrados`, ...sampleEvidence]
				},
				metricSampleSize('multiEnemyDeathShare')
			);
		}
		if (hasMetricSample('isolatedDeathShare') && isolatedDeaths !== null && isolatedDeaths >= 0.5) {
			addPattern(
				patterns,
				{
					id: 'isolated_death_context',
					label: 'Muertes con aliados lejos en la muestra previa',
					polarity: 'contexto',
					summary:
						'En parte de las muertes, la muestra previa no ubica aliados dentro de aproximadamente 2500 unidades del mapa; las posiciones son discretas y no revelan visión.',
					evidence: [`${percent(isolatedDeaths)}% de muertes con muestra previa sin aliado cercano`, ...sampleEvidence]
				},
				metricSampleSize('isolatedDeathShare')
			);
		}
		if (leadConversion !== null && leadGames.length >= 5 && leadConversion >= 0.7) {
			addPattern(
				patterns,
				{
					id: 'team_lead_conversion',
					label: 'Convierte ventajas de equipo en victorias',
					polarity: 'fortaleza',
					summary: 'Cuando su equipo aparece adelante en oro al minuto 15, suele cerrar la partida con victoria.',
					evidence: [`${percent(leadConversion)}% de victorias en ${leadGames.length} partidas con ventaja de equipo al minuto 15`]
				},
				leadGames.length
			);
		} else if (leadConversion !== null && leadGames.length >= 5 && leadConversion <= 0.4) {
			addPattern(
				patterns,
				{
					id: 'team_lead_conversion_opportunity',
					label: 'Oportunidad al cerrar partidas con ventaja',
					polarity: 'oportunidad',
					summary:
						'Varias partidas con ventaja de equipo al minuto 15 terminan en derrota; esto apunta a revisar el cierre, no a una causa única.',
					evidence: [`${percent(leadConversion)}% de victorias en ${leadGames.length} partidas con ventaja al minuto 15`]
				},
				leadGames.length
			);
		}
		if (comebackRate !== null && behindGames.length >= 5 && comebackRate >= 0.35) {
			addPattern(
				patterns,
				{
					id: 'team_comeback_resilience',
					label: 'Sostiene opciones desde atrás',
					polarity: 'fortaleza',
					summary: 'Consigue victorias con el equipo por detrás en oro al minuto 15 con cierta frecuencia.',
					evidence: [`${percent(comebackRate)}% de victorias en ${behindGames.length} partidas por detrás al minuto 15`]
				},
				behindGames.length
			);
		}
		if (profileKey === 'all') {
			const gamesByChampion = new Map<number, BehaviorSample[]>();
			for (const sample of samples) {
				const championId = sample.championId;
				gamesByChampion.set(championId, [...(gamesByChampion.get(championId) ?? []), sample]);
			}
			const mostPlayed = [...gamesByChampion.entries()].sort((a, b) => b[1].length - a[1].length)[0];
			if (mostPlayed && mostPlayed[1].length >= 10 && mostPlayed[1].length / samples.length >= 0.5) {
				addPattern(
					patterns,
					{
						id: 'champion_specialist',
						label: 'Pool concentrado en un campeón',
						polarity: 'estilo',
						summary: 'Una parte importante de la muestra reciente se concentra en un campeón.',
						evidence: [`${mostPlayed[1].length}/${samples.length} partidas con ${mostPlayed[1][0]!.championName} (${mostPlayed[0]})`]
					},
					samples.length
				);
			}
		}

		const recent = samples.slice(0, 10).map((sample) => sample.metrics);
		const previous = samples.slice(10, 20).map((sample) => sample.metrics);
		const trends =
			samples.length < 20
				? []
				: TREND_METRICS.flatMap(({ metric, label }) => {
						const current = average(recent.map((sample) => sample[metric]).filter(finite));
						const prior = average(previous.map((sample) => sample[metric]).filter(finite));
						if (current === null || prior === null) return [];
						const delta = current - prior;
						const tolerance = Math.max(Math.abs(prior) * 0.08, 0.05);
						const direction: BehaviorTrend['direction'] = Math.abs(delta) <= tolerance ? 'estable' : delta > 0 ? 'sube' : 'baja';
						return [{ metric, label, recent: current, previous: prior, delta, direction }];
					});
		return { sampleSize: samples.length, windowSize, metrics, patterns, trends };
	}

	return { sampleSize: samples.length, windowSize, metrics, patterns, trends: [] };
}

export function formatBehaviorPatterns(patterns: BehaviorPattern[]): string {
	if (patterns.length === 0) return 'No hay patrones recurrentes con evidencia suficiente en esta muestra.';
	return patterns
		.map(
			(pattern) =>
				`- ${pattern.label} [confianza ${pattern.confidence}; ${pattern.sampleSize} partidas]: ${pattern.summary} Evidencia: ${pattern.evidence.join('; ')}.`
		)
		.join('\n');
}

function parseJsonObject(value: string, description: string): Record<string, unknown> {
	let parsed: unknown;
	try {
		parsed = JSON.parse(value) as unknown;
	} catch (error) {
		throw new Error(`Stored ${description} is not valid JSON.`, { cause: error });
	}
	if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error(`Stored ${description} must be a JSON object.`);
	return parsed as Record<string, unknown>;
}

function parsePatterns(value: unknown): BehaviorPattern[] {
	if (!Array.isArray(value)) throw new Error('Stored behavior patterns must be an array.');
	return value.map((candidate) => {
		if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate))
			throw new Error('Stored behavior pattern must be an object.');
		const item = candidate as Record<string, unknown>;
		if (
			typeof item.id !== 'string' ||
			typeof item.label !== 'string' ||
			!['fortaleza', 'oportunidad', 'estilo', 'contexto'].includes(String(item.polarity)) ||
			!['baja', 'media', 'alta'].includes(String(item.confidence)) ||
			typeof item.summary !== 'string' ||
			!Array.isArray(item.evidence) ||
			!item.evidence.every((evidence) => typeof evidence === 'string') ||
			typeof item.sampleSize !== 'number' ||
			!Number.isSafeInteger(item.sampleSize)
		)
			throw new Error('Stored behavior pattern has an invalid shape.');
		return {
			id: item.id,
			label: item.label,
			polarity: item.polarity as BehaviorPolarity,
			confidence: item.confidence as BehaviorConfidence,
			summary: item.summary,
			evidence: item.evidence as string[],
			sampleSize: item.sampleSize
		};
	});
}

export function parseBehaviorMetricsJson(value: string): BehaviorMetrics {
	const item = parseJsonObject(value, 'behavior metrics');
	const numberKeys: Array<keyof BehaviorMetrics> = [
		'durationMinutes',
		'killsPer10',
		'deathsPer10',
		'assistsPer10',
		'earlyEngagementsPer10',
		'earlyDeathsPer10',
		'killParticipation',
		'csPerMinute',
		'earlyCsPerMinute',
		'lateCsPerMinute',
		'csRateChange',
		'laneGoldDiff10',
		'laneXpDiff10',
		'laneCsDiff10',
		'laneGoldDiff15',
		'teamGoldDiff10',
		'teamGoldDiff15',
		'damageShare',
		'objectiveDamageShare',
		'damagePer10',
		'damageTakenPer10',
		'damageMitigatedPer10',
		'healingPer10',
		'shieldingPer10',
		'crowdControlPer10',
		'visionScorePer10',
		'wardsPlacedPer10',
		'wardsKilledPer10',
		'jungleCsPerMinute',
		'roamSampleShare',
		'mapZoneCount',
		'objectivePresenceShare',
		'objectiveEventsObserved',
		'shutdownGoldLost',
		'multiEnemyDeathShare',
		'isolatedDeathShare',
		'deathsWhileLaneAhead'
	];
	for (const key of numberKeys) {
		const candidate = item[key];
		if (candidate !== null && (typeof candidate !== 'number' || !Number.isFinite(candidate)))
			throw new Error(`Stored behavior metric "${key}" is invalid.`);
	}
	if (typeof item.won !== 'boolean' || numberKeys.some((key) => !(key in item))) throw new Error('Stored behavior metrics are incomplete.');
	return item as unknown as BehaviorMetrics;
}

export function parseBehaviorPatternsJson(value: string): BehaviorPattern[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(value) as unknown;
	} catch (error) {
		throw new Error('Stored behavior patterns are not valid JSON.', { cause: error });
	}
	return parsePatterns(parsed);
}

export function parseBehaviorMetricSummariesJson(value: string): BehaviorProfileAnalysis['metrics'] {
	const parsed = parseJsonObject(value, 'behavior profile metrics');
	const result: BehaviorProfileAnalysis['metrics'] = {};
	for (const [key, candidate] of Object.entries(parsed)) {
		if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate))
			throw new Error(`Stored profile metric "${key}" is invalid.`);
		const summary = candidate as Record<string, unknown>;
		if (
			(summary.mean !== null && (typeof summary.mean !== 'number' || !Number.isFinite(summary.mean))) ||
			typeof summary.count !== 'number' ||
			!Number.isSafeInteger(summary.count)
		)
			throw new Error(`Stored profile metric "${key}" has an invalid shape.`);
		result[key as keyof BehaviorMetrics] = { mean: summary.mean as number | null, count: summary.count };
	}
	return result;
}

export function parseBehaviorTrendsJson(value: string): BehaviorTrend[] {
	let parsed: unknown;
	try {
		parsed = JSON.parse(value) as unknown;
	} catch (error) {
		throw new Error('Stored behavior trends are not valid JSON.', { cause: error });
	}
	if (!Array.isArray(parsed)) throw new Error('Stored behavior trends must be an array.');
	return parsed.map((candidate) => {
		if (candidate === null || typeof candidate !== 'object' || Array.isArray(candidate))
			throw new Error('Stored behavior trend must be an object.');
		const item = candidate as Record<string, unknown>;
		if (
			typeof item.metric !== 'string' ||
			typeof item.label !== 'string' ||
			!['sube', 'baja', 'estable'].includes(String(item.direction)) ||
			![item.recent, item.previous, item.delta].every((number) => typeof number === 'number' && Number.isFinite(number))
		)
			throw new Error('Stored behavior trend has an invalid shape.');
		return {
			metric: item.metric as keyof BehaviorMetrics,
			label: item.label,
			recent: item.recent as number,
			previous: item.previous as number,
			delta: item.delta as number,
			direction: item.direction as BehaviorTrend['direction']
		};
	});
}
