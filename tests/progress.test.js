import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getStars, setStars, totalStars, fromMap, nextToPerfect, worldSummary, worldLevels } from '../src/core/progress.js';

test('stars are stored per level and only ever improve', () => {
  let s = '';
  s = setStars(s, 3, 2);
  assert.equal(s, '002');
  assert.equal(getStars(s, 1), 0);
  assert.equal(getStars(s, 3), 2);
  assert.equal(getStars(s, 99), 0);
  assert.equal(setStars(s, 3, 1), s, 'never lowers a best');
  s = setStars(s, 3, 3);
  s = setStars(s, 1, 1);
  assert.equal(s, '103');
  assert.equal(totalStars(s), 4);
});

test('handles deep levels compactly', () => {
  const s = setStars('', 5000, 3);
  assert.equal(s.length, 5000);
  assert.equal(getStars(s, 5000), 3);
  assert.equal(totalStars(s), 3);
});

test('migrates the old map format', () => {
  assert.equal(fromMap({ 1: 3, 2: 1, 4: 2 }), '3102');
  assert.equal(fromMap(undefined), '');
});

test('finds the next level to perfect, only among reached levels', () => {
  assert.equal(nextToPerfect('3313', 5), 3);
  assert.equal(nextToPerfect('3333', 5), null);
  assert.equal(nextToPerfect('33', 5), 3, 'reached-but-unrecorded (e.g. skipped) levels count');
  assert.equal(nextToPerfect('', 1), null);
});

test('world summary counts unlocked levels only', () => {
  assert.deepEqual(worldLevels(1), [11, 12, 13, 14, 15, 16, 17, 18, 19, 20]);
  const s = '3333333333' + '321';
  assert.deepEqual(worldSummary(s, 0, 14), { earned: 30, max: 30, unlocked: 10, perfect: 10 });
  assert.deepEqual(worldSummary(s, 1, 14), { earned: 6, max: 12, unlocked: 4, perfect: 1 });
  assert.deepEqual(worldSummary(s, 2, 14), { earned: 0, max: 0, unlocked: 0, perfect: 0 });
});
