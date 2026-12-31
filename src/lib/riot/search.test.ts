import assert from 'node:assert/strict';
import test from 'node:test';
import { isOfficialRiotSource, requiresRecentSearch } from '../ai/search.js';

test('requires a fresh search for patch, meta and other time-sensitive League queries', () => {
	assert.equal(requiresRecentSearch('mejores builds del último parche'), true);
	assert.equal(requiresRecentSearch('current jungle tier list'), true);
	assert.equal(requiresRecentSearch('cómo funciona el rango de visión'), false);
	assert.equal(requiresRecentSearch('datos históricos', true), true);
});

test('only treats Riot-owned League domains as official search sources', () => {
	assert.equal(isOfficialRiotSource('https://www.leagueoflegends.com/en-us/news/'), true);
	assert.equal(isOfficialRiotSource('https://support.riotgames.com/article'), true);
	assert.equal(isOfficialRiotSource('https://riotgames.com.example.org/fake'), false);
	assert.equal(isOfficialRiotSource('http://riotgames.com/fake'), false);
	assert.equal(isOfficialRiotSource('not-a-url'), false);
});
