import assert from 'node:assert/strict';
import test from 'node:test';
import stringWidth from 'string-width';
import { short } from './format.js';

test('short keeps labels intact when they fit the terminal cell width', () => {
	assert.equal(short('Accounts: 42', 12), 'Accounts: 42');
});

test('short truncates by display columns without splitting wide graphemes', () => {
	const result = short('玩家账号 overview', 10);

	assert.ok(stringWidth(result) <= 10);
	assert.ok(result.endsWith('…'));
});
