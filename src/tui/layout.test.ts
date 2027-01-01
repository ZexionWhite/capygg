import assert from 'node:assert/strict';
import test from 'node:test';
import { getLayout } from './layout.js';
import { getNavigationRows, NAV } from './navigation.js';

test('uses a compact full-width layout for a short laptop terminal', () => {
	const layout = getLayout({ columns: 90, rows: 30 });

	assert.equal(layout.compact, true);
	assert.equal(layout.showSidebar, false);
	assert.equal(layout.sidebarWidth, 0);
	assert.equal(layout.maxListRows, 8);
	assert.equal(layout.maxCronRows, 1);
	assert.equal(layout.maxOverviewLogRows, 4);
});

test('keeps the sidebar and full header when the terminal has enough room', () => {
	const layout = getLayout({ columns: 136, rows: 42 });

	assert.equal(layout.compact, false);
	assert.equal(layout.dense, true);
	assert.equal(layout.showSidebar, true);
	assert.equal(layout.sidebarWidth, 34);
	assert.equal(layout.maxListRows, 16);
	assert.equal(layout.maxCronRows, 3);
	assert.equal(layout.maxOverviewLogRows, 7);
	assert.equal(getLayout({ columns: 160, rows: 80 }).maxOverviewLogRows, 12);
});

test('keeps navigation usable without forcing an oversized terminal', () => {
	const layout = getLayout({ columns: 80, rows: 24 });

	assert.equal(layout.showSidebar, false);
	assert.equal(layout.compact, true);
	assert.ok(layout.contentWidth >= 24);
	assert.ok(layout.maxListRows >= 1);
});

test('packs every navigation destination into five bounded sidebar rows', () => {
	const rows = getNavigationRows();
	const laptopTerminal = getLayout({ columns: 136, rows: 36 });

	assert.equal(rows.length, 5);
	assert.ok(rows.every((row) => row.length <= 2));
	assert.deepEqual(
		rows
			.flat()
			.map((item) => item.id)
			.sort(),
		NAV.map((item) => item.id).sort()
	);
	assert.equal(laptopTerminal.showSidebar, true);
});
