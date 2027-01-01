import stringWidth from 'string-width';
import type { LogLevel } from '../lib/telemetry.js';
import { C } from './theme.js';

export function sparkline(values: number[]): string {
	const bars = '▁▂▃▄▅▆▇█';
	const max = Math.max(1, ...values);

	return values.map((value) => bars[Math.min(7, Math.floor((value / max) * 7))]!).join('');
}

export function formatMs(value: number): string {
	if (value < 1_000) return `${Math.round(value)}ms`;
	return `${(value / 1_000).toFixed(1)}s`;
}

export function levelColor(level: LogLevel): string {
	if (level === 'error' || level === 'fatal') return C.red;
	if (level === 'warn') return C.yellow;
	if (level === 'debug' || level === 'trace') return C.muted;
	return C.green;
}

export function short(value: string, max: number): string {
	if (max <= 0) return '';
	if (stringWidth(value) <= max) return value;
	if (max === 1) return '…';
	let result = '';
	for (const { segment } of graphemeSegmenter.segment(value)) {
		if (stringWidth(result + segment + '…') > max) break;
		result += segment;
	}
	return `${result}…`;
}

const graphemeSegmenter = new Intl.Segmenter('en', {
	granularity: 'grapheme'
});

export function fitColumn(value: string | number, width: number): string {
	if (width <= 0) return '';

	const text = String(value);
	const actualWidth = stringWidth(text);

	if (actualWidth <= width) {
		return text + ' '.repeat(width - actualWidth);
	}

	const ellipsis = '…';
	let result = '';

	for (const { segment } of graphemeSegmenter.segment(text)) {
		const candidate = result + segment;

		if (stringWidth(candidate + ellipsis) > width) break;

		result = candidate;
	}

	const output = result + ellipsis;

	return output + ' '.repeat(Math.max(0, width - stringWidth(output)));
}

export interface AccountColumnWidths {
	first: number;
	second: number;
	region: number;
	solo: number;
	level: number;
	matches: number;
}

export function getAccountColumnWidths(availableWidth: number): AccountColumnWidths {
	const minimum = [10, 10, 5, 9, 3, 6];
	const maximum = [22, 22, 7, 20, 5, 9];
	const widths = [...minimum];

	const expansionOrder = [0, 1, 3, 5, 2, 4];

	let remaining = Math.max(
		0,
		Math.min(
			availableWidth,
			maximum.reduce((sum, width) => sum + width, 0)
		) - minimum.reduce((sum, width) => sum + width, 0)
	);

	for (const index of expansionOrder) {
		const capacity = maximum[index]! - widths[index]!;
		const addition = Math.min(capacity, remaining);

		widths[index] += addition;
		remaining -= addition;

		if (remaining <= 0) break;
	}

	return {
		first: widths[0]!,
		second: widths[1]!,
		region: widths[2]!,
		solo: widths[3]!,
		level: widths[4]!,
		matches: widths[5]!
	};
}

export function providerLabel(provider: string): string {
	switch (provider.toLowerCase()) {
		case 'riot':
			return 'Riot';
		case 'discord':
			return 'Discord';
		case 'ddragon':
			return 'Data Dragon';
		case 'communitydragon':
			return 'CommunityDragon';
		default:
			return provider;
	}
}

export function providerShortLabel(provider: string): string {
	switch (provider.toLowerCase()) {
		case 'riot':
			return 'RIOT';
		case 'discord':
			return 'DISCORD';
		case 'ddragon':
			return 'DATADRAGON';
		case 'communitydragon':
			return 'COMMUNITYDRAGON';
		default:
			return provider.toUpperCase();
	}
}

export function requestsPerMinuteColor(requests: number): string {
	if (requests <= 5) return C.green;
	if (requests <= 15) return C.yellow;
	return C.red;
}

export function windowStart(total: number, selected: number, size: number): number {
	return Math.max(0, Math.min(selected - Math.floor(size / 2), total - size));
}
