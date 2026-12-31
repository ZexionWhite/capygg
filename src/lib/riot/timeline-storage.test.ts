import assert from 'node:assert/strict';
import test from 'node:test';
import { extractTimelineRecords, InvalidTimelineStorageError } from './timeline-storage.js';

test('normalizes frame coordinates and event locations for every timeline participant', () => {
	const rawJson = JSON.stringify({
		metadata: { participants: ['puuid-one', 'puuid-two', 'puuid-three'] },
		info: {
			frames: [
				{
					timestamp: 60_000,
					participantFrames: {
						'1': {
							position: { x: 100, y: 200 },
							totalGold: 900,
							currentGold: 300,
							xp: 500,
							level: 4,
							minionsKilled: 20,
							jungleMinionsKilled: 2
						},
						'2': { position: { x: 300, y: 400 }, level: 4 }
					},
					events: [
						{
							type: 'CHAMPION_KILL',
							timestamp: 55_000,
							killerId: 1,
							victimId: 2,
							assistingParticipantIds: [3],
							bounty: 300,
							shutdownBounty: 700,
							position: { x: 250, y: 350 }
						},
						{ type: 'WARD_PLACED', timestamp: 58_000, creatorId: 1, wardType: 'YELLOW_TRINKET', position: { x: 110, y: 210 } }
					]
				}
			]
		}
	});

	const result = extractTimelineRecords('NA1_123', rawJson);
	assert.deepEqual(
		result.positions.map(({ participantId, puuid, timestamp, x, y }) => ({ participantId, puuid, timestamp, x, y })),
		[
			{ participantId: 1, puuid: 'puuid-one', timestamp: 60_000, x: 100, y: 200 },
			{ participantId: 2, puuid: 'puuid-two', timestamp: 60_000, x: 300, y: 400 }
		]
	);
	assert.equal(result.positions[0]?.minionsKilled, 20);
	assert.deepEqual(
		result.events.map(({ type, killerPuuid, victimPuuid, creatorPuuid, x, y }) => ({
			type,
			killerPuuid,
			victimPuuid,
			creatorPuuid,
			x,
			y
		})),
		[
			{ type: 'CHAMPION_KILL', killerPuuid: 'puuid-one', victimPuuid: 'puuid-two', creatorPuuid: null, x: 250, y: 350 },
			{ type: 'WARD_PLACED', killerPuuid: null, victimPuuid: null, creatorPuuid: 'puuid-one', x: 110, y: 210 }
		]
	);
	assert.equal(result.events[0]?.assistingPuuidsJson, '["puuid-three"]');
	assert.equal(result.events[0]?.bounty, 300);
	assert.equal(result.events[0]?.shutdownBounty, 700);
});

test('rejects invalid stored timeline JSON or missing frames', () => {
	assert.throws(() => extractTimelineRecords('NA1_123', '{'), InvalidTimelineStorageError);
	assert.throws(() => extractTimelineRecords('NA1_123', JSON.stringify({ metadata: { participants: [] }, info: {} })), InvalidTimelineStorageError);
});
