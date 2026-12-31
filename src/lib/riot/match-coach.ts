import { locateSummonersRiftZone } from './map-zones.js';

export interface CoachParticipant {
	participantId: number | null;
	puuid: string;
	teamId: number | null;
	teamPosition: string | null;
	individualPosition: string | null;
	championName: string;
	kills: number;
	deaths: number;
	assists: number;
	goldEarned: number | null;
	totalMinionsKilled: number | null;
	neutralMinionsKilled: number | null;
	champLevel: number | null;
	visionScore: number | null;
}

export interface CoachPosition {
	participantId: number;
	timestamp: number;
	x: number;
	y: number;
	totalGold: number | null;
	xp: number | null;
	level: number | null;
	minionsKilled: number | null;
	jungleMinionsKilled: number | null;
}

export interface CoachEvent {
	timestamp: number;
	type: string;
	teamId: number | null;
	killerId: number | null;
	victimId: number | null;
	assistingParticipantIdsJson: string | null;
	bounty: number | null;
	shutdownBounty: number | null;
	monsterType: string | null;
	monsterSubType: string | null;
	buildingType: string | null;
	laneType: string | null;
	creatorId: number | null;
	x: number | null;
	y: number | null;
}

export interface CoachLobbyHistory {
	puuid: string;
	wins: number;
	games: number;
}

export interface MatchCoachInput {
	mapId: number | null;
	durationSeconds: number;
	playerPuuid: string;
	participants: CoachParticipant[];
	positions: CoachPosition[];
	events: CoachEvent[];
	lobbyHistory?: CoachLobbyHistory[];
}

const clock = (milliseconds: number): string =>
	`${Math.floor(milliseconds / 60_000)}:${String(Math.floor((milliseconds % 60_000) / 1_000)).padStart(2, '0')}`;
const signed = (value: number): string => `${value > 0 ? '+' : ''}${value}`;
const distance = (a: { x: number; y: number }, b: { x: number; y: number }): number => Math.round(Math.hypot(a.x - b.x, a.y - b.y));
const parseIds = (value: string | null): number[] => {
	if (!value) return [];
	try {
		const parsed: unknown = JSON.parse(value);
		return Array.isArray(parsed) ? parsed.filter((id): id is number => typeof id === 'number' && Number.isSafeInteger(id)) : [];
	} catch {
		return [];
	}
};

function priorPosition(positions: CoachPosition[], participantId: number, timestamp: number): CoachPosition | null {
	let closest: CoachPosition | null = null;
	for (const position of positions) {
		if (position.participantId !== participantId || position.timestamp > timestamp) continue;
		if (!closest || position.timestamp > closest.timestamp) closest = position;
	}
	return closest && timestamp - closest.timestamp <= 60_000 ? closest : null;
}

function nearestPosition(positions: CoachPosition[], timestamp: number, participantId: number): CoachPosition | null {
	let closest: CoachPosition | null = null;
	for (const position of positions) {
		if (position.participantId !== participantId || position.timestamp > timestamp) continue;
		if (!closest || position.timestamp > closest.timestamp) closest = position;
	}
	return closest && timestamp - closest.timestamp <= 60_000 ? closest : null;
}

function goldAt(positions: CoachPosition[], participantId: number, timestamp: number): number | null {
	return nearestPosition(positions, timestamp, participantId)?.totalGold ?? null;
}

function teamGoldDifference(participants: CoachParticipant[], positions: CoachPosition[], teamId: number | null, timestamp: number): number | null {
	if (teamId === null) return null;
	const teams = [
		teamId,
		...new Set(participants.map((participant) => participant.teamId).filter((id): id is number => id !== null && id !== teamId))
	];
	if (teams.length !== 2) return null;
	const totals = teams.map((team) => {
		const gold = participants
			.filter((participant) => participant.teamId === team && participant.participantId !== null)
			.map((participant) => goldAt(positions, participant.participantId!, timestamp));
		return gold.length === 5 && gold.every((value): value is number => value !== null) ? gold.reduce((sum, value) => sum + value, 0) : null;
	});
	return totals[0] === null || totals[1] === null ? null : totals[0] - totals[1];
}

export function buildMatchCoachEvidence(input: MatchCoachInput): string {
	const player = input.participants.find((participant) => participant.puuid === input.playerPuuid);
	if (!player) return 'No encontré al participante en las estadísticas guardadas.';

	const lines = [
		`Partida de ${Math.floor(input.durationSeconds / 60)} min; mapa ${input.mapId ?? 'no informado'}.`,
		`Jugador: ${player.championName} · rol Riot ${player.teamPosition ?? player.individualPosition ?? 'no identificado'} · ${player.kills}/${player.deaths}/${player.assists} · nivel ${player.champLevel ?? '?'} · oro final ${player.goldEarned ?? '?'} · CS ${player.totalMinionsKilled ?? '?'} + campamentos ${player.neutralMinionsKilled ?? '?'} · visión ${player.visionScore ?? '?'}.`
	];
	const laneOpponent = input.participants.find(
		(participant) =>
			player.teamId !== null &&
			participant.teamId !== null &&
			participant.teamId !== player.teamId &&
			(player.teamPosition ?? player.individualPosition) !== null &&
			(participant.teamPosition ?? participant.individualPosition) === (player.teamPosition ?? player.individualPosition)
	);
	const lobbyHistory = new Map((input.lobbyHistory ?? []).map((sample) => [sample.puuid, sample]));
	const teamSamples = [
		player.teamId,
		...new Set(input.participants.map((item) => item.teamId).filter((team): team is number => team !== null && team !== player.teamId))
	];
	if (teamSamples.length === 2) {
		const sides = teamSamples.map((teamId) => {
			const samples = input.participants
				.filter((participant) => participant.teamId === teamId)
				.map((participant) => ({ participant, sample: lobbyHistory.get(participant.puuid) }))
				.filter((entry): entry is { participant: CoachParticipant; sample: CoachLobbyHistory } =>
					Boolean(entry.sample && entry.sample.games > 0)
				);
			const qualified = samples.filter((entry) => entry.sample.games >= 10);
			return { teamId, samples, qualified };
		});
		const sideLines = sides.map(({ teamId }) => {
			const side = teamId === player.teamId ? 'aliados' : 'rivales';
			const values = input.participants
				.filter((participant) => participant.teamId === teamId)
				.map((participant) => {
					const sample = lobbyHistory.get(participant.puuid);
					return sample && sample.games > 0
						? `${participant.championName} ${Math.round((sample.wins / sample.games) * 100)}% (${sample.wins}/${sample.games}, n=${sample.games})`
						: `${participant.championName} sin historial previo guardado`;
				});
			return `${side}: ${values.join(' · ')}`;
		});
		lines.push(`Winrate previo en esta misma cola (hasta 20 partidas anteriores guardadas por jugador): ${sideLines.join(' | ')}.`);
		if (sides.every((side) => side.qualified.length >= 3)) {
			const averages = sides.map(
				(side) => side.qualified.reduce((sum, entry) => sum + entry.sample.wins / entry.sample.games, 0) / side.qualified.length
			);
			const gap = averages[0]! - averages[1]!;
			lines.push(
				`Contexto de lobby (solo ${sides[0]!.qualified.length} aliados y ${sides[1]!.qualified.length} rivales con n>=10): WR medio por jugador ${Math.round(averages[0]! * 100)}% aliados vs ${Math.round(averages[1]! * 100)}% rivales; brecha ${Math.round(gap * 100)} puntos. Es una señal histórica, no una estimación de probabilidad de ganar ni prueba de lobby imposible.`
			);
		} else {
			lines.push('No hay cobertura suficiente de historiales previos para comparar de forma sólida el winrate del lobby.');
		}
	}
	if (laneOpponent) {
		lines.push(
			`Rival del mismo rol: ${laneOpponent.championName} · ${laneOpponent.kills}/${laneOpponent.deaths}/${laneOpponent.assists} · oro final ${laneOpponent.goldEarned ?? '?'} · CS ${(laneOpponent.totalMinionsKilled ?? 0) + (laneOpponent.neutralMinionsKilled ?? 0)}.`
		);
	}

	const playerPositions = input.positions
		.filter((position) => position.participantId === player.participantId)
		.sort((a, b) => a.timestamp - b.timestamp);
	if (player.participantId !== null && playerPositions.length > 0) {
		const route: string[] = [];
		const zoneCounts = new Map<string, number>();
		let previousZone: string | null = null;
		for (const position of playerPositions) {
			const zone = locateSummonersRiftZone(input.mapId, position.x, position.y) ?? 'zona no clasificada';
			zoneCounts.set(zone, (zoneCounts.get(zone) ?? 0) + 1);
			if (zone !== previousZone) {
				route.push(`${clock(position.timestamp)} ${zone}`);
				previousZone = zone;
			}
		}
		lines.push(`Recorrido estimado (${playerPositions.length} muestras de posición, no continuo): ${route.slice(0, 18).join(' → ')}.`);
		lines.push(`Muestras por zona: ${[...zoneCounts].map(([zone, count]) => `${zone} ${count}`).join(' · ')}.`);

		const checkpoints = playerPositions.filter((position) => position.timestamp > 0 && position.timestamp % 300_000 === 0);
		const selected = checkpoints.slice(0, 8);
		for (const position of selected) {
			const opponentGold =
				laneOpponent?.participantId !== null && laneOpponent?.participantId !== undefined
					? goldAt(input.positions, laneOpponent.participantId, position.timestamp)
					: null;
			const teamGold = input.participants
				.filter((participant) => participant.teamId === player.teamId && participant.participantId !== null)
				.map((participant) => goldAt(input.positions, participant.participantId!, position.timestamp))
				.filter((value): value is number => value !== null);
			const enemyGold = input.participants
				.filter((participant) => participant.teamId !== player.teamId && participant.participantId !== null)
				.map((participant) => goldAt(input.positions, participant.participantId!, position.timestamp))
				.filter((value): value is number => value !== null);
			const laneLead =
				opponentGold === null || position.totalGold === null ? '' : ` · diferencia vs rival ${signed(position.totalGold - opponentGold)} oro`;
			const teamLead =
				teamGold.length === 5 && enemyGold.length === 5
					? ` · diferencia del equipo ${signed(teamGold.reduce((sum, gold) => sum + gold, 0) - enemyGold.reduce((sum, gold) => sum + gold, 0))}`
					: '';
			lines.push(
				`Checkpoint ${clock(position.timestamp)}: oro ${position.totalGold ?? '?'}${laneLead}${teamLead} · XP ${position.xp ?? '?'} · nivel ${position.level ?? '?'} · CS ${position.minionsKilled ?? '?'} + campamentos ${position.jungleMinionsKilled ?? '?'}.`
			);
		}
	} else {
		lines.push('No hay suficientes posiciones indexadas para reconstruir el recorrido.');
	}

	const objectives = input.events.filter(
		(event) =>
			(event.type === 'ELITE_MONSTER_KILL' &&
				/DRAGON|BARON|RIFTHERALD|HORDE/i.test(`${event.monsterType ?? ''} ${event.monsterSubType ?? ''}`)) ||
			event.type === 'BUILDING_KILL'
	);
	const byId = new Map(
		input.participants.filter((participant) => participant.participantId !== null).map((participant) => [participant.participantId!, participant])
	);
	if (player.participantId !== null && player.teamId !== null) {
		const teamKills = input.events.filter(
			(event) => event.type === 'CHAMPION_KILL' && event.killerId !== null && byId.get(event.killerId)?.teamId === player.teamId
		);
		const playerKillParticipation = teamKills.filter(
			(event) => event.killerId === player.participantId || parseIds(event.assistingParticipantIdsJson).includes(player.participantId!)
		).length;
		const playerKills = teamKills.filter((event) => event.killerId === player.participantId).length;
		const playerDeaths = input.events.filter((event) => event.type === 'CHAMPION_KILL' && event.victimId === player.participantId).length;
		if (teamKills.length > 0) {
			lines.push(
				`Participación en peleas: ${playerKills} kills propias y participación en ${playerKillParticipation}/${teamKills.length} kills registradas de su equipo (${Math.round((playerKillParticipation / teamKills.length) * 100)}%); ${playerDeaths} muertes en timeline.`
			);
		}
	}
	const playerEvents = input.events
		.filter(
			(event) =>
				event.type === 'CHAMPION_KILL' &&
				player.participantId !== null &&
				(event.killerId === player.participantId ||
					event.victimId === player.participantId ||
					parseIds(event.assistingParticipantIdsJson).includes(player.participantId))
		)
		.sort((a, b) => a.timestamp - b.timestamp);
	if (playerEvents.length > 0) {
		for (const event of playerEvents.slice(0, 12)) {
			const isDeath = event.victimId === player.participantId;
			const isKill = event.killerId === player.participantId;
			const action = isDeath ? 'muerte' : isKill ? 'kill' : 'asistencia en kill';
			const contributorIds = [
				...new Set([event.killerId, ...parseIds(event.assistingParticipantIdsJson)].filter((id): id is number => id !== null))
			];
			const enemiesInKill = contributorIds.filter((id) => byId.get(id)?.teamId !== undefined && byId.get(id)?.teamId !== player.teamId);
			const coordinates =
				event.x === null || event.y === null
					? ''
					: ` · ${locateSummonersRiftZone(input.mapId, event.x, event.y) ?? 'coordenadas sin zona nombrada'} (${event.x}, ${event.y})`;
			const details = [`${action} min ${clock(event.timestamp)}${coordinates}`];
			if (isDeath && enemiesInKill.length > 0)
				details.push(`${enemiesInKill.length} rival(es) involucrado(s) en el kill según killer+asistencias`);
			if (isDeath && event.shutdownBounty !== null && event.shutdownBounty > 0)
				details.push(`shutdown reportado ${event.shutdownBounty} de oro`);

			if (isDeath && event.x !== null && event.y !== null && player.participantId !== null) {
				const playerSample = priorPosition(input.positions, player.participantId, event.timestamp);
				if (playerSample) {
					const age = event.timestamp - playerSample.timestamp;
					const teammates = input.participants
						.filter(
							(participant) =>
								participant.teamId === player.teamId &&
								participant.participantId !== null &&
								participant.participantId !== player.participantId
						)
						.map((participant) => nearestPosition(input.positions, playerSample.timestamp, participant.participantId!))
						.filter((position): position is CoachPosition => position !== null);
					const nearestAlly = teammates.length ? Math.min(...teammates.map((position) => distance(position, playerSample))) : null;
					const priorPlayerGold = playerSample.totalGold;
					const priorOpponentGold =
						laneOpponent?.participantId !== null && laneOpponent?.participantId !== undefined
							? goldAt(input.positions, laneOpponent.participantId, playerSample.timestamp)
							: null;
					const lead =
						priorPlayerGold !== null && priorOpponentGold !== null
							? ` · diferencia previa vs rival ${signed(priorPlayerGold - priorOpponentGold)} oro`
							: '';
					details.push(
						`muestra previa ${clock(playerSample.timestamp)} (${Math.round(age / 1000)} s antes)${nearestAlly === null ? '' : ` · aliado más cercano a ~${nearestAlly} unidades del mapa`}${lead}`
					);
					const afterTimestamp = input.positions
						.filter((position) => position.timestamp > event.timestamp && position.timestamp - event.timestamp <= 60_000)
						.reduce<number | null>(
							(closest, position) => (closest === null || position.timestamp < closest ? position.timestamp : closest),
							null
						);
					const beforeTeamLead = teamGoldDifference(input.participants, input.positions, player.teamId, playerSample.timestamp);
					const afterTeamLead =
						afterTimestamp === null ? null : teamGoldDifference(input.participants, input.positions, player.teamId, afterTimestamp);
					if (beforeTeamLead !== null && afterTeamLead !== null) {
						const afterAge = Math.round((afterTimestamp! - event.timestamp) / 1000);
						details.push(
							`diferencia de oro del equipo ${signed(beforeTeamLead)} antes y ${signed(afterTeamLead)} en muestra ~${afterAge} s después; asociación temporal, no causal`
						);
					}
				}
			}
			if (!isDeath && (isKill || parseIds(event.assistingParticipantIdsJson).includes(player.participantId ?? -1))) {
				const followUp = objectives.find(
					(objective) =>
						objective.timestamp >= event.timestamp &&
						objective.timestamp - event.timestamp <= 120_000 &&
						(objective.teamId === player.teamId ||
							(objective.killerId !== null && byId.get(objective.killerId)?.teamId === player.teamId))
				);
				if (followUp)
					details.push(
						`${followUp.monsterSubType ?? followUp.monsterType ?? followUp.buildingType ?? 'objetivo'} del equipo ${Math.round((followUp.timestamp - event.timestamp) / 1000)} s después; relación temporal, no causal`
					);
			}
			lines.push(`Evento: ${details.join(' · ')}.`);
		}
	}

	const jungleEvents = input.events.filter(
		(event) =>
			event.type === 'ELITE_MONSTER_KILL' &&
			event.killerId === player.participantId &&
			(player.teamPosition === 'JUNGLE' || player.individualPosition === 'JUNGLE')
	);
	if (jungleEvents.length > 0) {
		lines.push(
			`Jungla: eventos de monstruos atribuidos al jugador: ${jungleEvents
				.slice(0, 12)
				.map((event) => `${clock(event.timestamp)} ${event.monsterSubType ?? event.monsterType ?? 'tipo no informado'}`)
				.join(' · ')}.`
		);
	}

	if (objectives.length > 0) {
		lines.push(
			`Objetivos/estructuras registrados: ${objectives
				.slice(0, 12)
				.map((event) => {
					const side = event.teamId === player.teamId ? 'su equipo' : event.teamId === null ? 'equipo no informado' : 'equipo rival';
					const personal = event.killerId === player.participantId ? ' (atribuido personalmente)' : '';
					return `${clock(event.timestamp)} ${event.monsterSubType ?? event.monsterType ?? event.buildingType ?? 'estructura'} para ${side}${personal}`;
				})
				.join(' · ')}.`
		);
	}

	const wardsPlaced = input.events.filter((event) => event.type === 'WARD_PLACED' && event.creatorId === player.participantId).length;
	const wardsKilled = input.events.filter((event) => event.type === 'WARD_KILL' && event.killerId === player.participantId).length;
	if (wardsPlaced > 0 || wardsKilled > 0) lines.push(`Eventos de visión de timeline: ${wardsPlaced} wards colocados · ${wardsKilled} destruidos.`);

	lines.push(
		'Para responder qué hizo bien, qué hizo mal o si hubo mala suerte, priorizá evidencia concreta: ventajas por checkpoint, farmeo frente al rival, participación en kills, objetivos, muertes/contexto y WR histórico previo del lobby con su tamaño de muestra. Separá habilidad/decisiones de contexto del lobby; no digas "ingánable" ni atribuyas el resultado a suerte por el resultado final o por muestras pequeñas. Si la evidencia no alcanza, decilo. Cerrá con mejoras accionables si los datos las respaldan. Confianza: alta para estadísticas y eventos explícitos de Riot; media para zonas, rutas y proximidad estimadas con posiciones muestreadas; baja para causalidad y suerte. La timeline no muestra visión completa, oleadas, intenciones ni movimiento continuo; no atribuyas la derrota a un solo evento.'
	);
	return lines.join('\n');
}
