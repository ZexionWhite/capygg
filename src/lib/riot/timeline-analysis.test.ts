import assert from 'node:assert/strict';
import test from 'node:test';
import { analyzeMatchTimeline } from './timeline-analysis.js';

const playerFrame = (totalGold: number, xp: number, level: number, minionsKilled: number) => ({
	totalGold,
	currentGold: 300,
	xp,
	level,
	minionsKilled,
	jungleMinionsKilled: 5
});

test('extracts match events and aligned player/opponent checkpoints', () => {
	const timeline = {
		info: {
			frames: [
				{ timestamp: 0, participantFrames: {} },
				{
					timestamp: 5 * 60_000,
					participantFrames: {
						'1': playerFrame(1_200, 1_000, 6, 35),
						'6': playerFrame(1_300, 1_100, 6, 38)
					},
					events: [{ type: 'CHAMPION_KILL', timestamp: 4 * 60_000, killerId: 1, victimId: 6, assistingParticipantIds: [2] }]
				},
				{
					timestamp: 6 * 60_000,
					participantFrames: {},
					events: [{ type: 'ITEM_PURCHASED', timestamp: 6 * 60_000, participantId: 1, itemId: 3157 }]
				},
				{
					timestamp: 10 * 60_000,
					participantFrames: {
						'1': playerFrame(3_000, 4_000, 10, 85),
						'6': playerFrame(3_300, 4_200, 10, 90)
					},
					events: [
						{ type: 'CHAMPION_KILL', timestamp: 8 * 60_000, killerId: 2, victimId: 1, assistingParticipantIds: [] },
						{ type: 'CHAMPION_KILL', timestamp: 9 * 60_000, killerId: 2, victimId: 6, assistingParticipantIds: [1] },
						{ type: 'WARD_PLACED', timestamp: 7 * 60_000, creatorId: 1 },
						{ type: 'WARD_KILL', timestamp: 8 * 60_000, killerId: 1 },
						{ type: 'ELITE_MONSTER_KILL', timestamp: 9 * 60_000, killerId: 2, monsterSubType: 'DRAGON' }
					]
				}
			]
		}
	};

	const result = analyzeMatchTimeline(JSON.stringify(timeline), 1, 6, new Set([1, 2]), 20 * 60);
	assert.ok(result);
	assert.deepEqual(result.deathTimestamps, [8 * 60_000]);
	assert.equal(result.kills, 1);
	assert.equal(result.assists, 1);
	assert.equal(result.teamKills, 3);
	assert.deepEqual(result.snapshots, [
		{ minute: 5, totalGold: 1_200, currentGold: 300, xp: 1_000, level: 6, cs: 40 },
		{ minute: 10, totalGold: 3_000, currentGold: 300, xp: 4_000, level: 10, cs: 90 }
	]);
	assert.equal(result.opponentSnapshots[1]?.totalGold, 3_300);
	assert.deepEqual(result.itemPurchases, [{ minute: 6, itemId: 3157 }]);
	assert.equal(result.wardsPlaced, 1);
	assert.equal(result.wardsKilled, 1);
	assert.deepEqual(result.objectives, [{ minute: 9, type: 'ELITE_MONSTER_KILL', subType: 'DRAGON' }]);
});

test('rejects malformed or structurally invalid timeline data', () => {
	assert.equal(analyzeMatchTimeline('{', 1, null, new Set(), 1_200), null);
	assert.equal(analyzeMatchTimeline(JSON.stringify({ info: { frames: 'invalid' } }), 1, null, new Set(), 1_200), null);
});

test('does not reuse a stale frame for a later checkpoint when frames are missing', () => {
	const timeline = {
		info: {
			frames: [
				{ timestamp: 0, participantFrames: {} },
				{ timestamp: 10 * 60_000, participantFrames: { '1': playerFrame(3_000, 4_000, 10, 85) } }
			]
		}
	};

	const result = analyzeMatchTimeline(JSON.stringify(timeline), 1, null, new Set(), 20 * 60);
	assert.ok(result);
	assert.deepEqual(result.snapshots, [{ minute: 10, totalGold: 3_000, currentGold: 300, xp: 4_000, level: 10, cs: 90 }]);
});
