export interface TimelinePositionRecord {
	matchId: string;
	participantId: number;
	puuid: string | null;
	timestamp: number;
	x: number;
	y: number;
	totalGold: number | null;
	currentGold: number | null;
	xp: number | null;
	level: number | null;
	minionsKilled: number | null;
	jungleMinionsKilled: number | null;
}

export interface TimelineEventRecord {
	matchId: string;
	eventIndex: number;
	timestamp: number;
	type: string;
	participantId: number | null;
	participantPuuid: string | null;
	creatorId: number | null;
	creatorPuuid: string | null;
	killerId: number | null;
	killerPuuid: string | null;
	victimId: number | null;
	victimPuuid: string | null;
	bounty: number | null;
	shutdownBounty: number | null;
	assistingParticipantIdsJson: string | null;
	assistingPuuidsJson: string | null;
	itemId: number | null;
	skillSlot: number | null;
	wardType: string | null;
	monsterType: string | null;
	monsterSubType: string | null;
	buildingType: string | null;
	laneType: string | null;
	teamId: number | null;
	x: number | null;
	y: number | null;
	rawJson: string;
}

export class InvalidTimelineStorageError extends Error {
	public constructor(message: string) {
		super(message);
		this.name = 'InvalidTimelineStorageError';
	}
}

type JsonRecord = Record<string, unknown>;

const record = (value: unknown): JsonRecord | null =>
	value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : null;
const integer = (value: unknown): number | null => (typeof value === 'number' && Number.isSafeInteger(value) ? value : null);
const string = (value: unknown): string | null => (typeof value === 'string' ? value : null);
const optionalInteger = (source: JsonRecord, key: string): number | null => integer(source[key]);
const optionalString = (source: JsonRecord, key: string): string | null => string(source[key]);

export function extractTimelineRecords(matchId: string, rawJson: string): { positions: TimelinePositionRecord[]; events: TimelineEventRecord[] } {
	let parsed: unknown;
	try {
		parsed = JSON.parse(rawJson) as unknown;
	} catch (error) {
		throw new InvalidTimelineStorageError(`Stored timeline is not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
	}

	const root = record(parsed);
	const metadata = record(root?.metadata);
	const info = record(root?.info);
	const participantIds = metadata?.participants;
	const frames = info?.frames;
	if (!Array.isArray(participantIds) || !participantIds.every((puuid) => typeof puuid === 'string') || !Array.isArray(frames)) {
		throw new InvalidTimelineStorageError('Stored timeline is missing participant metadata or frames.');
	}

	const puuidFor = (participantId: number | null): string | null =>
		participantId !== null && participantId > 0 ? ((participantIds[participantId - 1] as string | undefined) ?? null) : null;
	const positions: TimelinePositionRecord[] = [];
	const events: TimelineEventRecord[] = [];

	for (const [frameIndex, rawFrame] of frames.entries()) {
		const frame = record(rawFrame);
		const timestamp = integer(frame?.timestamp);
		const participantFrames = record(frame?.participantFrames);
		const frameEvents = frame?.events;
		if (!frame || timestamp === null || !participantFrames || !Array.isArray(frameEvents)) {
			throw new InvalidTimelineStorageError(`Stored timeline frame ${frameIndex} has an invalid shape.`);
		}

		for (const [id, rawParticipantFrame] of Object.entries(participantFrames)) {
			const participantId = integer(Number(id));
			const participantFrame = record(rawParticipantFrame);
			const position = record(participantFrame?.position);
			const x = integer(position?.x);
			const y = integer(position?.y);
			if (participantId === null || !participantFrame || x === null || y === null) continue;

			positions.push({
				matchId,
				participantId,
				puuid: puuidFor(participantId),
				timestamp,
				x,
				y,
				totalGold: optionalInteger(participantFrame, 'totalGold'),
				currentGold: optionalInteger(participantFrame, 'currentGold'),
				xp: optionalInteger(participantFrame, 'xp'),
				level: optionalInteger(participantFrame, 'level'),
				minionsKilled: optionalInteger(participantFrame, 'minionsKilled'),
				jungleMinionsKilled: optionalInteger(participantFrame, 'jungleMinionsKilled')
			});
		}

		for (const rawEvent of frameEvents) {
			const event = record(rawEvent);
			const eventTimestamp = integer(event?.timestamp);
			const type = string(event?.type);
			if (!event || eventTimestamp === null || type === null) {
				throw new InvalidTimelineStorageError(`Stored timeline event in frame ${frameIndex} has an invalid shape.`);
			}

			const participantId = optionalInteger(event, 'participantId');
			const creatorId = optionalInteger(event, 'creatorId');
			const killerId = optionalInteger(event, 'killerId');
			const victimId = optionalInteger(event, 'victimId');
			const assists = Array.isArray(event.assistingParticipantIds)
				? event.assistingParticipantIds.map(integer).filter((id): id is number => id !== null)
				: null;
			const position = record(event.position);

			events.push({
				matchId,
				eventIndex: events.length,
				timestamp: eventTimestamp,
				type,
				participantId,
				participantPuuid: puuidFor(participantId),
				creatorId,
				creatorPuuid: puuidFor(creatorId),
				killerId,
				killerPuuid: puuidFor(killerId),
				victimId,
				victimPuuid: puuidFor(victimId),
				bounty: optionalInteger(event, 'bounty'),
				shutdownBounty: optionalInteger(event, 'shutdownBounty'),
				assistingParticipantIdsJson: assists ? JSON.stringify(assists) : null,
				assistingPuuidsJson: assists ? JSON.stringify(assists.map(puuidFor).filter((puuid): puuid is string => puuid !== null)) : null,
				itemId: optionalInteger(event, 'itemId'),
				skillSlot: optionalInteger(event, 'skillSlot'),
				wardType: optionalString(event, 'wardType'),
				monsterType: optionalString(event, 'monsterType'),
				monsterSubType: optionalString(event, 'monsterSubType'),
				buildingType: optionalString(event, 'buildingType'),
				laneType: optionalString(event, 'laneType'),
				teamId: optionalInteger(event, 'teamId'),
				x: integer(position?.x),
				y: integer(position?.y),
				rawJson: JSON.stringify(event)
			});
		}
	}

	return { positions, events };
}
