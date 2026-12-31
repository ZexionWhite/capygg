import assert from 'node:assert/strict';
import test from 'node:test';
import {
	analyzePlayerMatchBehavior,
	parseBehaviorMetricsJson,
	summarizeBehaviorProfile,
	type BehaviorMatchInput,
	type BehaviorParticipant,
	type BehaviorSample
} from './behavior-analysis.js';

function makeParticipant(
	participantId: number,
	puuid: string,
	teamId: number,
	role: string,
	overrides: Partial<BehaviorParticipant> = {}
): BehaviorParticipant {
	return {
		participantId,
		puuid,
		teamId,
		championId: participantId,
		championName: `Champion ${participantId}`,
		teamPosition: role,
		individualPosition: role,
		win: teamId === 100,
		kills: 1,
		deaths: 1,
		assists: 2,
		totalMinionsKilled: 180,
		neutralMinionsKilled: 10,
		goldEarned: 12_000,
		champExperience: 15_000,
		totalDamageDealtToChampions: 20_000,
		damageDealtToObjectives: 2_000,
		damageDealtToTurrets: 1_000,
		totalDamageTaken: 15_000,
		damageSelfMitigated: 5_000,
		totalHeal: 1_000,
		totalDamageShieldedOnTeammates: 300,
		timeCCingOthers: 20,
		visionScore: 25,
		wardsPlaced: 15,
		wardsKilled: 5,
		...overrides
	};
}

function makeInput(timelineAvailable = true): BehaviorMatchInput {
	const roles = ['MID', 'TOP', 'JUNGLE', 'BOTTOM', 'UTILITY'];
	const participants = [
		...roles.map((role, index) => makeParticipant(index + 1, `ally-${index + 1}`, 100, role)),
		...roles.map((role, index) => makeParticipant(index + 6, `enemy-${index + 6}`, 200, role, { win: false }))
	];
	const positions = participants.flatMap((participant) => {
		const ahead = participant.teamId === 100;
		const gold = participant.teamPosition === 'MID' ? (ahead ? 5_000 : 4_000) : ahead ? 4_000 : 4_500;
		const cs = participant.teamPosition === 'MID' ? (ahead ? 70 : 60) : 50;
		return [0, 600_000, 900_000, 1_200_000, 1_800_000].map((timestamp) => ({
			participantId: participant.participantId!,
			timestamp,
			x: participant.teamPosition === 'MID' ? 7_000 : 4_000,
			y: 7_000,
			totalGold: gold + (timestamp / 60_000) * 100,
			xp: 1_000 + timestamp / 1_000,
			minionsKilled: Math.round((cs * timestamp) / 600_000),
			jungleMinionsKilled: 0
		}));
	});
	const events = [
		{
			timestamp: 300_000,
			type: 'CHAMPION_KILL',
			teamId: 100,
			killerId: 1,
			victimId: 6,
			assistingParticipantIdsJson: '[]',
			shutdownBounty: null,
			monsterType: null,
			monsterSubType: null,
			buildingType: null,
			x: 7_000,
			y: 7_000
		},
		{
			timestamp: 720_000,
			type: 'CHAMPION_KILL',
			teamId: 200,
			killerId: 6,
			victimId: 1,
			assistingParticipantIdsJson: '[7,8]',
			shutdownBounty: 300,
			monsterType: null,
			monsterSubType: null,
			buildingType: null,
			x: 7_000,
			y: 7_000
		}
	];
	return {
		mapId: 11,
		queueId: 420,
		durationSeconds: 1_800,
		playerPuuid: 'ally-1',
		participants,
		positions: timelineAvailable ? positions : [],
		events: timelineAvailable ? events : [],
		timelineAvailable
	};
}

function makeSamples(count: number): BehaviorSample[] {
	const analysis = analyzePlayerMatchBehavior(makeInput());
	return Array.from({ length: count }, (_, index) => ({
		matchId: `NA1_${index}`,
		gameStartTimestamp: new Date(Date.UTC(2026, 0, index + 1)),
		championId: 1,
		championName: 'Champion 1',
		metrics: {
			...analysis.metrics,
			laneGoldDiff10: 500,
			laneCsDiff10: 5,
			deathsPer10: index < 10 ? 1 : 2
		}
	}));
}

test('extracts timeline-backed early combat and lane advantage without inferring unavailable data', () => {
	const result = analyzePlayerMatchBehavior(makeInput());
	assert.equal(result.metrics.earlyEngagementsPer10, 2 / 3);
	assert.equal(result.metrics.earlyDeathsPer10, 2 / 3);
	assert.equal(result.metrics.laneGoldDiff10, 1_000);
	assert.equal(result.metrics.laneCsDiff10, 10);
	assert.equal(result.metrics.killParticipation, 1);
	assert.equal(result.quality.timeline, true);

	const withoutTimeline = analyzePlayerMatchBehavior(makeInput(false));
	assert.equal(withoutTimeline.metrics.earlyEngagementsPer10, null);
	assert.equal(withoutTimeline.metrics.killParticipation, null);
	assert.equal(withoutTimeline.quality.timeline, false);

	const otherMap = analyzePlayerMatchBehavior({ ...makeInput(), mapId: 12 });
	assert.equal(otherMap.metrics.isolatedDeathShare, null);
	assert.equal(otherMap.metrics.objectivePresenceShare, null);
	assert.equal(otherMap.metrics.roamSampleShare, null);
});

test('requires a recurring sample for profile patterns and compares recent games with the previous window', () => {
	const small = summarizeBehaviorProfile(makeSamples(7), 10, 'queue:420');
	assert.equal(small.patterns.length, 0);

	const profile = summarizeBehaviorProfile(makeSamples(20), 20, 'queue:420');
	assert.ok(profile.patterns.some((pattern) => pattern.id === 'lane_advantage_pattern'));
	assert.ok(profile.trends.some((trend) => trend.metric === 'deathsPer10' && trend.direction === 'baja'));

	const sparseTimeline = makeSamples(10).map((sample, index) => ({
		...sample,
		metrics: {
			...sample.metrics,
			earlyEngagementsPer10: index < 2 ? 2 : null,
			earlyDeathsPer10: index < 2 ? 1 : null,
			killParticipation: index < 2 ? 1 : null
		}
	}));
	const sparseProfile = summarizeBehaviorProfile(sparseTimeline, 10, 'queue:420');
	assert.ok(!sparseProfile.patterns.some((pattern) => ['aggressive_early_style', 'recurring_early_deaths'].includes(pattern.id)));
});

test('rejects incomplete persisted metrics rather than interpreting corrupted values', () => {
	assert.throws(() => parseBehaviorMetricsJson('{"won":true,"durationMinutes":20}'), /invalid|incomplete/);
});
