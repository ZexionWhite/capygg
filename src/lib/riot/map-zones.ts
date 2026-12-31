const SUMMONERS_RIFT_MAP_ID = 11;
const TOP_LANE = [
	[1_000, 1_000],
	[1_000, 10_400],
	[4_300, 13_800],
	[14_000, 14_000]
] as const;
const BOTTOM_LANE = [
	[1_000, 1_000],
	[10_400, 1_000],
	[13_800, 4_300],
	[14_000, 14_000]
] as const;

function distanceToSegment(x: number, y: number, start: readonly [number, number], end: readonly [number, number]): number {
	const dx = end[0] - start[0];
	const dy = end[1] - start[1];
	const lengthSquared = dx * dx + dy * dy;
	const projection = lengthSquared === 0 ? 0 : Math.max(0, Math.min(1, ((x - start[0]) * dx + (y - start[1]) * dy) / lengthSquared));
	return Math.hypot(x - (start[0] + projection * dx), y - (start[1] + projection * dy));
}

function distanceToPath(x: number, y: number, path: readonly (readonly [number, number])[]): number {
	let closest = Number.POSITIVE_INFINITY;
	for (let index = 1; index < path.length; index++) {
		closest = Math.min(closest, distanceToSegment(x, y, path[index - 1]!, path[index]!));
	}
	return closest;
}

function near(x: number, y: number, target: readonly [number, number], radius: number): boolean {
	return Math.hypot(x - target[0], y - target[1]) <= radius;
}

/** Classifies Riot's world coordinates into broad, approximate Summoner's Rift regions. */
export function locateSummonersRiftZone(mapId: number | null, x: number, y: number): string | null {
	if (mapId !== SUMMONERS_RIFT_MAP_ID || !Number.isFinite(x) || !Number.isFinite(y)) return null;

	if (near(x, y, [5_000, 10_400], 1_300)) return 'pozo del Nashor';
	if (near(x, y, [9_866, 4_414], 1_300)) return 'pozo del dragón';
	if (x <= 2_500 && y <= 2_500) return 'base azul';
	if (x >= 12_500 && y >= 12_500) return 'base roja';

	const topDistance = distanceToPath(x, y, TOP_LANE);
	const bottomDistance = distanceToPath(x, y, BOTTOM_LANE);
	const midDistance = distanceToSegment(x, y, [1_500, 1_500], [13_500, 13_500]);
	const inRiverBand = x >= 3_500 && x <= 11_500 && y >= 3_500 && y <= 11_500 && x + y >= 12_800 && x + y <= 17_200;

	if (inRiverBand && midDistance <= 1_000) return 'mid (cruce del río)';
	if (inRiverBand) return x < 7_500 ? 'río, lado Nashor' : 'río, lado dragón';
	if (topDistance <= 1_050) return 'top';
	if (bottomDistance <= 1_050) return 'bot';
	if (midDistance <= 1_000) return 'mid';
	return x + y < 15_000 ? 'jungla del lado azul' : 'jungla del lado rojo';
}
