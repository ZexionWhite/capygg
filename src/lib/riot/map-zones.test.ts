import assert from 'node:assert/strict';
import test from 'node:test';
import { locateSummonersRiftZone } from './map-zones.js';

test('classifies known Summoner’s Rift landmarks and broad regions', () => {
	assert.equal(locateSummonersRiftZone(11, 5_000, 10_400), 'pozo del Nashor');
	assert.equal(locateSummonersRiftZone(11, 9_866, 4_414), 'pozo del dragón');
	assert.equal(locateSummonersRiftZone(11, 1_000, 8_000), 'top');
	assert.equal(locateSummonersRiftZone(11, 8_000, 1_000), 'bot');
	assert.equal(locateSummonersRiftZone(11, 7_500, 7_500), 'mid (cruce del río)');
	assert.equal(locateSummonersRiftZone(11, 6_500, 8_500), 'río, lado Nashor');
	assert.equal(locateSummonersRiftZone(11, 8_500, 6_500), 'río, lado dragón');
	assert.equal(locateSummonersRiftZone(11, 1_000, 1_000), 'base azul');
	assert.equal(locateSummonersRiftZone(11, 14_000, 14_000), 'base roja');
});

test('does not apply Summoner’s Rift labels to other maps', () => {
	assert.equal(locateSummonersRiftZone(12, 5_000, 10_400), null);
	assert.equal(locateSummonersRiftZone(null, 5_000, 10_400), null);
});
