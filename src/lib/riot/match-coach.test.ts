import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMatchCoachEvidence, type CoachParticipant, type CoachPosition } from './match-coach.js';

const participants: CoachParticipant[] = [
	{
		participantId: 1,
		puuid: 'player',
		teamId: 100,
		teamPosition: 'TOP',
		individualPosition: 'TOP',
		championName: 'Garen',
		kills: 2,
		deaths: 1,
		assists: 0,
		goldEarned: 5_000,
		totalMinionsKilled: 80,
		neutralMinionsKilled: 0,
		champLevel: 8,
		visionScore: 5
	},
	{
		participantId: 2,
		puuid: 'opponent',
		teamId: 200,
		teamPosition: 'TOP',
		individualPosition: 'TOP',
		championName: 'Darius',
		kills: 1,
		deaths: 2,
		assists: 0,
		goldEarned: 4_200,
		totalMinionsKilled: 75,
		neutralMinionsKilled: 0,
		champLevel: 7,
		visionScore: 4
	},
	...Array.from({ length: 8 }, (_, index) => ({
		participantId: index < 3 ? index + 3 : index + 3,
		puuid: `other-${index}`,
		teamId: index < 4 ? 100 : 200,
		teamPosition: null,
		individualPosition: null,
		championName: 'Champion',
		kills: 0,
		deaths: 0,
		assists: 0,
		goldEarned: 4_000,
		totalMinionsKilled: 0,
		neutralMinionsKilled: 0,
		champLevel: 6,
		visionScore: 0
	}))
];

const frame: CoachPosition[] = participants.map((participant, index) => ({
	participantId: participant.participantId!,
	timestamp: 300_000,
	x: index === 0 ? 1_000 : index === 2 ? 8_000 : 1_200 + index * 100,
	y: index === 0 ? 8_000 : index === 2 ? 1_000 : 8_000,
	totalGold: index === 0 ? 5_000 : index === 1 ? 4_200 : 4_000,
	xp: 3_000,
	level: index === 0 ? 8 : 7,
	minionsKilled: 80,
	jungleMinionsKilled: 0
}));
const positions: CoachPosition[] = [
	...frame,
	...frame.map((position) => ({ ...position, timestamp: 360_000, totalGold: (position.totalGold ?? 0) + 100 }))
];

test('reports measured lead, sampled death context, shutdown and role-relevant events', () => {
	const evidence = buildMatchCoachEvidence({
		mapId: 11,
		durationSeconds: 1_500,
		playerPuuid: 'player',
		participants,
		positions,
		lobbyHistory: participants.map((participant) => ({
			puuid: participant.puuid,
			wins: participant.teamId === 100 ? 4 : 18,
			games: 20
		})),
		events: [
			{
				timestamp: 250_000,
				type: 'CHAMPION_KILL',
				teamId: null,
				killerId: 1,
				victimId: 7,
				assistingParticipantIdsJson: '[]',
				bounty: null,
				shutdownBounty: null,
				monsterType: null,
				monsterSubType: null,
				buildingType: null,
				laneType: null,
				creatorId: null,
				x: 1_000,
				y: 8_000
			},
			{
				timestamp: 330_000,
				type: 'CHAMPION_KILL',
				teamId: null,
				killerId: 7,
				victimId: 1,
				assistingParticipantIdsJson: '[8,9]',
				bounty: 300,
				shutdownBounty: 700,
				monsterType: null,
				monsterSubType: null,
				buildingType: null,
				laneType: null,
				creatorId: null,
				x: 1_050,
				y: 8_050
			},
			{
				timestamp: 300_000,
				type: 'ELITE_MONSTER_KILL',
				teamId: 100,
				killerId: 3,
				victimId: null,
				assistingParticipantIdsJson: null,
				bounty: null,
				shutdownBounty: null,
				monsterType: 'DRAGON',
				monsterSubType: 'AIR_DRAGON',
				buildingType: null,
				laneType: null,
				creatorId: null,
				x: 9_866,
				y: 4_414
			},
			{
				timestamp: 600_000,
				type: 'ELITE_MONSTER_KILL',
				teamId: null,
				killerId: 1,
				victimId: null,
				assistingParticipantIdsJson: null,
				bounty: null,
				shutdownBounty: null,
				monsterType: 'DRAGON',
				monsterSubType: 'AIR_DRAGON',
				buildingType: null,
				laneType: null,
				creatorId: null,
				x: 9_866,
				y: 4_414
			}
		]
	});

	assert.match(evidence, /diferencia previa vs rival \+800 oro/);
	assert.match(evidence, /Participación en peleas: 1 kills propias y participación en 1\/1 kills registradas de su equipo \(100%\)/);
	assert.match(evidence, /3 rival\(es\) involucrado\(s\)/);
	assert.match(evidence, /shutdown reportado 700 de oro/);
	assert.match(evidence, /aliado más cercano a ~\d+ unidades del mapa/);
	assert.match(evidence, /diferencia de oro del equipo \+800 antes y \+800 en muestra ~30 s después/);
	assert.match(evidence, /AIR_DRAGON del equipo 50 s después; relación temporal/);
	assert.match(evidence, /Objetivos\/estructuras registrados: 5:00 AIR_DRAGON para su equipo/);
	assert.match(evidence, /Para responder qué hizo bien, qué hizo mal o si hubo mala suerte, priorizá evidencia concreta/);
	assert.match(evidence, /WR medio por jugador 20% aliados vs 90% rivales; brecha -70 puntos/);
	assert.match(evidence, /no una estimación de probabilidad de ganar ni prueba de lobby imposible/);
	assert.match(evidence, /Confianza: alta para estadísticas y eventos explícitos de Riot/);
	assert.match(evidence, /La timeline no muestra visión completa/);
});

test('does not infer death proximity from stale or missing position samples', () => {
	const evidence = buildMatchCoachEvidence({
		mapId: 11,
		durationSeconds: 1_500,
		playerPuuid: 'player',
		participants: participants.slice(0, 2),
		positions: positions.filter((position) => position.participantId === 1 && position.timestamp === 300_000),
		events: [
			{
				timestamp: 400_001,
				type: 'CHAMPION_KILL',
				teamId: null,
				killerId: 2,
				victimId: 1,
				assistingParticipantIdsJson: 'invalid-json',
				bounty: null,
				shutdownBounty: null,
				monsterType: null,
				monsterSubType: null,
				buildingType: null,
				laneType: null,
				creatorId: null,
				x: 1_050,
				y: 8_050
			}
		]
	});

	assert.match(evidence, /Evento: muerte/);
	assert.doesNotMatch(evidence, /muestra previa/);
});

test('does not claim a lobby mismatch from small historical win-rate samples', () => {
	const evidence = buildMatchCoachEvidence({
		mapId: 11,
		durationSeconds: 1_500,
		playerPuuid: 'player',
		participants,
		positions: [],
		events: [],
		lobbyHistory: participants.map((participant) => ({
			puuid: participant.puuid,
			wins: participant.teamId === 100 ? 1 : 3,
			games: 4
		}))
	});

	assert.match(evidence, /n=4/);
	assert.match(evidence, /No hay cobertura suficiente de historiales previos/);
	assert.doesNotMatch(evidence, /WR medio por jugador/);
});

test('does not compare lobby averages without at least three qualified players per side', () => {
	const history = participants
		.filter((participant) => participant.teamId !== 100 || participant.puuid === 'player' || participant.puuid === 'other-0')
		.map((participant) => ({
			puuid: participant.puuid,
			wins: participant.teamId === 100 ? 4 : 18,
			games: 20
		}));
	const evidence = buildMatchCoachEvidence({
		mapId: 11,
		durationSeconds: 1_500,
		playerPuuid: 'player',
		participants,
		positions: [],
		events: [],
		lobbyHistory: history
	});

	assert.match(evidence, /No hay cobertura suficiente de historiales previos/);
	assert.doesNotMatch(evidence, /WR medio por jugador/);
});
