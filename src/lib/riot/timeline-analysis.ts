interface TimelineSnapshot {
	minute: number;
	totalGold: number | null;
	currentGold: number | null;
	xp: number | null;
	level: number | null;
	cs: number | null;
}

interface ItemPurchase {
	minute: number;
	itemId: number;
}

interface ObjectiveEvent {
	minute: number;
	type: string;
	subType: string | null;
}

export interface MatchTimelineAnalysis {
	frameCount: number;
	eventCount: number;
	deathTimestamps: number[];
	kills: number;
	assists: number;
	teamKills: number;
	snapshots: TimelineSnapshot[];
	opponentSnapshots: TimelineSnapshot[];
	itemPurchases: ItemPurchase[];
	wardsPlaced: number;
	wardsKilled: number;
	objectives: ObjectiveEvent[];
}

type JsonRecord = Record<string, unknown>;

const record = (value: unknown): JsonRecord | null =>
	value !== null && typeof value === 'object' && !Array.isArray(value) ? (value as JsonRecord) : null;
const number = (value: unknown): number | null => (typeof value === 'number' && Number.isFinite(value) ? value : null);
const participantFrame = (frames: JsonRecord, participantId: number) => record(frames[String(participantId)]);

function snapshotAt(frames: JsonRecord[], participantId: number, minute: number): TimelineSnapshot | null {
	const targetTimestamp = minute * 60_000;
	const frame = frames.filter((candidate) => (number(candidate.timestamp) ?? Number.POSITIVE_INFINITY) <= targetTimestamp).at(-1);
	if (frame && targetTimestamp - (number(frame.timestamp) ?? 0) > 60_000) return null;
	const participantFrames = frame ? record(frame.participantFrames) : null;
	const player = participantFrames ? participantFrame(participantFrames, participantId) : null;
	if (!player) return null;

	const minions = number(player.minionsKilled);
	const jungleMinions = number(player.jungleMinionsKilled);
	return {
		minute,
		totalGold: number(player.totalGold),
		currentGold: number(player.currentGold),
		xp: number(player.xp),
		level: number(player.level),
		cs: minions === null && jungleMinions === null ? null : (minions ?? 0) + (jungleMinions ?? 0)
	};
}

/** Converts Riot's stored raw timeline into only verifiable, timestamped facts. */
export function analyzeMatchTimeline(
	rawJson: string,
	playerId: number,
	opponentId: number | null,
	teammateIds: ReadonlySet<number>,
	gameDurationSeconds: number
): MatchTimelineAnalysis | null {
	let parsed: unknown;
	try {
		parsed = JSON.parse(rawJson) as unknown;
	} catch {
		return null;
	}

	const info = record(record(parsed)?.info);
	const rawFrames = info?.frames;
	if (!Array.isArray(rawFrames)) return null;

	const frames = rawFrames.map(record).filter((frame): frame is JsonRecord => frame !== null);
	const events = frames.flatMap((frame) => {
		const items = frame.events;
		return Array.isArray(items) ? items.map(record).filter((event): event is JsonRecord => event !== null) : [];
	});

	const deathTimestamps: number[] = [];
	const itemPurchases: ItemPurchase[] = [];
	const objectives: ObjectiveEvent[] = [];
	let kills = 0;
	let assists = 0;
	let teamKills = 0;
	let wardsPlaced = 0;
	let wardsKilled = 0;

	for (const event of events) {
		const type = typeof event.type === 'string' ? event.type : '';
		const timestamp = number(event.timestamp);
		if (!type || timestamp === null) continue;

		if (type === 'CHAMPION_KILL') {
			const killerId = number(event.killerId);
			const victimId = number(event.victimId);
			const assistantIds = Array.isArray(event.assistingParticipantIds)
				? event.assistingParticipantIds.map(number).filter((id): id is number => id !== null)
				: [];
			if (killerId === playerId) kills++;
			if (victimId === playerId) deathTimestamps.push(timestamp);
			if (assistantIds.includes(playerId)) assists++;
			if (killerId !== null && teammateIds.has(killerId)) teamKills++;
		} else if (type === 'ITEM_PURCHASED' && number(event.participantId) === playerId) {
			const itemId = number(event.itemId);
			if (itemId !== null) itemPurchases.push({ minute: Math.floor(timestamp / 60_000), itemId });
		} else if (type === 'WARD_PLACED' && number(event.creatorId ?? event.participantId) === playerId) {
			wardsPlaced++;
		} else if (type === 'WARD_KILL' && number(event.killerId ?? event.participantId) === playerId) {
			wardsKilled++;
		} else if (type === 'ELITE_MONSTER_KILL' || type === 'BUILDING_KILL') {
			const killerId = number(event.killerId);
			if (killerId !== null && teammateIds.has(killerId)) {
				objectives.push({
					minute: Math.floor(timestamp / 60_000),
					type,
					subType:
						typeof event.monsterSubType === 'string'
							? event.monsterSubType
							: typeof event.buildingType === 'string'
								? event.buildingType
								: null
				});
			}
		}
	}

	const checkpoints = [5, 10, 15, 20, 25, 30].filter((minute) => minute * 60 < gameDurationSeconds);
	const snapshots = checkpoints
		.map((minute) => snapshotAt(frames, playerId, minute))
		.filter((snapshot): snapshot is TimelineSnapshot => snapshot !== null);
	const opponentSnapshots =
		opponentId === null
			? []
			: checkpoints
					.map((minute) => snapshotAt(frames, opponentId, minute))
					.filter((snapshot): snapshot is TimelineSnapshot => snapshot !== null);

	return {
		frameCount: frames.length,
		eventCount: events.length,
		deathTimestamps,
		kills,
		assists,
		teamKills,
		snapshots,
		opponentSnapshots,
		itemPurchases,
		wardsPlaced,
		wardsKilled,
		objectives
	};
}
