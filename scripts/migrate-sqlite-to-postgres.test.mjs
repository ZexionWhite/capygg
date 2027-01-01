import test from 'node:test';
import assert from 'node:assert/strict';
import { formatCsvRow, quoteIdentifier } from './migrate-sqlite-to-postgres.mjs';

test('CSV import preserves null, quotes, delimiters, and embedded newlines', () => {
	const columns = [
		{ column_name: 'nullable', data_type: 'text' },
		{ column_name: 'message', data_type: 'text' },
		{ column_name: 'flag', data_type: 'boolean' }
	];

	assert.equal(
		formatCsvRow({ nullable: null, message: 'one,"two"\nthree', flag: 1 }, columns),
		'\\N,"one,""two""\nthree","true"\n'
	);
});

test('CSV import keeps timestamp values in UTC for PostgreSQL timestamp columns', () => {
	assert.equal(
		formatCsvRow(
			{ createdAt: '2026-12-30T15:40:00.123Z' },
			[{ column_name: 'createdAt', data_type: 'timestamp without time zone' }]
		),
		'"2026-12-30 15:40:00.123"\n'
	);
});

test('CSV import preserves SQLite 64-bit integers and booleans', () => {
	assert.equal(
		formatCsvRow(
			{ id: 9007199254740993n, enabled: 1n },
			[
				{ column_name: 'id', data_type: 'bigint' },
				{ column_name: 'enabled', data_type: 'boolean' }
			]
		),
		'"9007199254740993","true"\n'
	);
});

test('SQL identifiers are quoted safely', () => {
	assert.equal(quoteIdentifier('odd"name'), '"odd""name"');
});
