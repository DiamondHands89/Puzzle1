import { test } from 'node:test';
import assert from 'node:assert/strict';
import { generateLevel, rotateMask, bitCount, tapsToSolve } from '../src/core/generator.js';
import { difficultyFor, effectiveDifficulty, worldFor } from '../src/core/difficulty.js';
import { Puzzle } from '../src/core/puzzle.js';

const SAMPLE = [...Array.from({ length: 300 }, (_, i) => i + 1), 499, 500, 999, 1000, 5000, 12345, 100000];

test('rotateMask rotates clockwise and is periodic', () => {
  assert.equal(rotateMask(1, 1), 2); // N → E
  assert.equal(rotateMask(8, 1), 1); // W → N
  for (let m = 0; m < 16; m++) assert.equal(rotateMask(m, 4), m);
  assert.equal(tapsToSolve(0b0101, 1), 1);
  assert.equal(tapsToSolve(0b0101, 2), 0); // straight pipe has period 2
});

test('levels are deterministic', () => {
  for (const L of [1, 7, 42, 999]) {
    assert.deepEqual(generateLevel(L), generateLevel(L));
  }
});

test('every level is a spanning tree, scrambled, and solvable at par', () => {
  for (const L of SAMPLE) {
    const g = generateLevel(L);
    const n = g.cols * g.rows;
    assert.equal(g.tiles.length, n);
    const edges = g.tiles.reduce((s, t) => s + bitCount(t.base), 0) / 2;
    assert.equal(edges, n - 1, `level ${L}: tree must have n-1 edges`);
    assert.ok(g.tiles.every((t) => t.base !== 0), `level ${L}: no empty tiles`);
    assert.ok(g.par > 0, `level ${L}: must not start solved`);

    const p = new Puzzle(L);
    assert.equal(p.solved, false, `level ${L} starts unsolved`);

    // Play the intended solution with real taps and count them.
    let taps = 0;
    for (const [a, b] of p.pairs) {
      while (!(p.isCorrect(a) && p.isCorrect(b))) { p.tap(a); taps++; assert.ok(taps < 10000); }
    }
    for (let i = 0; i < p.size; i++) {
      while (!p.isCorrect(i)) { p.tap(i); taps++; assert.ok(taps < 10000); }
    }
    assert.equal(p.solved, true, `level ${L} solvable`);
    assert.equal(taps, g.par, `level ${L}: par is exact`);
    if (g.moveLimit != null) assert.ok(g.moveLimit >= g.par + 2, `level ${L}: move limit leaves slack`);
  }
});

test('board fits a phone screen and difficulty never shrinks', () => {
  let prevArea = 0;
  for (let L = 1; L <= 2000; L++) {
    const c = difficultyFor(L);
    assert.ok(c.cols <= 8 && c.rows <= 11);
    // Compare like-for-like positions in the saw-tooth.
    if (L > 10) {
      const prev = difficultyFor(L - 10);
      assert.ok(c.cols * c.rows >= prev.cols * prev.rows);
      assert.ok(c.fogRatio >= prev.fogRatio);
      assert.ok(c.linkPairs >= prev.linkPairs);
      assert.ok(c.branch >= prev.branch);
      if (prev.moveFactor != null) assert.ok(c.moveFactor <= prev.moveFactor);
    }
    prevArea = Math.max(prevArea, c.cols * c.rows);
  }
  assert.equal(prevArea, 88);
  assert.ok(effectiveDifficulty(10) > effectiveDifficulty(11));
});

test('mechanics unlock on schedule', () => {
  assert.equal(generateLevel(5).moveLimit, null);
  assert.notEqual(generateLevel(6).moveLimit, null);
  assert.ok(!generateLevel(11).tiles.some((t) => t.fog));
  assert.ok(generateLevel(30).tiles.some((t) => t.fog));
  assert.equal(generateLevel(21).pairs.length, 0);
  assert.ok(generateLevel(25).pairs.length >= 1);
});

test('hints always make progress and never break solvability', () => {
  for (const L of [3, 15, 33, 77, 250]) {
    const p = new Puzzle(L);
    let guard = 0;
    while (!p.solved) {
      const h = p.hint();
      assert.ok(h, `level ${L}: hint available while unsolved`);
      for (const { index } of h.tiles) assert.ok(p.isCorrect(index));
      assert.ok(++guard < 200);
    }
    assert.equal(p.moves, 0, 'hints do not cost moves');
  }
});

test('linked tiles rotate together; locked tiles ignore taps', () => {
  const p = new Puzzle(40);
  assert.ok(p.pairs.length > 0);
  const [a, b] = p.pairs[0];
  const ra = p.tiles[a].rot, rb = p.tiles[b].rot;
  p.tap(a);
  assert.equal(p.tiles[a].rot, (ra + 1) % 4);
  assert.equal(p.tiles[b].rot, (rb + 1) % 4);
  p.tiles[a].locked = true;
  assert.equal(p.tap(a), null);
});

test('move limit stops taps and addMoves resumes play', () => {
  const p = new Puzzle(60);
  const free = p.tiles.findIndex((t, i) => i !== p.source && t.link === -1);
  while (!p.outOfMoves) p.tap(free);
  assert.equal(p.tap(free), null);
  p.addMoves(5);
  assert.ok(p.tap(free));
});

test('worlds cycle forever with distinct names', () => {
  assert.equal(worldFor(1).name, 'Aurora');
  assert.equal(worldFor(11).name, 'Nebula');
  assert.equal(worldFor(81).name, 'Aurora II');
  assert.equal(worldFor(10).number, 1);
});
