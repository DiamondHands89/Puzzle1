// Procedural level generator.
//
// A level is a random spanning tree over the grid, grown outward from the
// central "core". Each cell's set of tree edges becomes its tile shape; the
// tiles are then rotated at random. Because the tree itself is a solution,
// every generated level is guaranteed solvable, and the minimum number of
// taps ("par") can be computed exactly for the intended solution.

import { mulberry32, hashSeed, shuffle } from './rng.js';
import { difficultyFor, moveLimitFor } from './difficulty.js';

export const N = 1, E = 2, S = 4, W = 8;
export const DIRS = [N, E, S, W];
export const OPP = { [N]: S, [E]: W, [S]: N, [W]: E };
export const DX = { [N]: 0, [E]: 1, [S]: 0, [W]: -1 };
export const DY = { [N]: -1, [E]: 0, [S]: 1, [W]: 0 };

/** Rotate a connection mask clockwise by `times` quarter turns. */
export function rotateMask(mask, times = 1) {
  let m = mask & 15;
  const t = ((times % 4) + 4) % 4;
  for (let i = 0; i < t; i++) m = ((m << 1) | (m >> 3)) & 15;
  return m;
}

export function bitCount(m) {
  let c = 0;
  while (m) { c += m & 1; m >>= 1; }
  return c;
}

/** Fewest clockwise taps that turn (base rotated by rot) back into base. */
export function tapsToSolve(base, rot) {
  for (let t = 0; t < 4; t++) {
    if (rotateMask(base, rot + t) === base) return t;
  }
  return 0;
}

export function generateLevel(level, seedSalt = 'lumina-v1') {
  const cfg = difficultyFor(level);
  const rnd = mulberry32(hashSeed(seedSalt, cfg.level));
  const { cols, rows } = cfg;
  const n = cols * rows;
  const idx = (x, y) => y * cols + x;

  const masks = new Uint8Array(n);
  const visited = new Uint8Array(n);
  const depth = new Int32Array(n).fill(-1);
  const source = idx(Math.floor(cols / 2), Math.floor(rows / 2));

  const neighbors = (c) => {
    const x = c % cols, y = (c / cols) | 0;
    const out = [];
    for (const d of DIRS) {
      const nx = x + DX[d], ny = y + DY[d];
      if (nx >= 0 && ny >= 0 && nx < cols && ny < rows) out.push([d, idx(nx, ny)]);
    }
    return out;
  };

  // Growing-tree algorithm. Phase 1 discourages 4-way crosses; anything it
  // strands is picked up in phase 2 without that restriction.
  visited[source] = 1;
  depth[source] = 0;
  let active = [source];
  const capped = [];
  let remaining = n - 1;
  let allowCross = false;

  while (remaining > 0) {
    if (active.length === 0) {
      active = capped.splice(0);
      allowCross = true;
      if (active.length === 0) break; // cannot happen on a connected grid
    }
    const pick = rnd() < cfg.branch ? Math.floor(rnd() * active.length) : active.length - 1;
    const c = active[pick];
    const open = neighbors(c).filter(([, nb]) => !visited[nb]);
    if (open.length === 0) {
      active.splice(pick, 1);
      continue;
    }
    if (!allowCross && bitCount(masks[c]) >= 3 && rnd() > cfg.crossChance) {
      active.splice(pick, 1);
      capped.push(c);
      continue;
    }
    const [d, nb] = open[Math.floor(rnd() * open.length)];
    masks[c] |= d;
    masks[nb] |= OPP[d];
    visited[nb] = 1;
    depth[nb] = depth[c] + 1;
    active.push(nb);
    remaining--;
  }

  const tiles = [];
  for (let i = 0; i < n; i++) {
    tiles.push({ base: masks[i], rot: 0, fog: false, link: -1, depth: depth[i] });
  }

  const isSymmetric = (m) => m === 15 || m === 0;

  // Fog tiles — never the core.
  if (cfg.fogRatio > 0) {
    const candidates = shuffle([...Array(n).keys()].filter((i) => i !== source), rnd);
    const count = Math.round(n * cfg.fogRatio);
    for (let k = 0; k < count && k < candidates.length; k++) tiles[candidates[k]].fog = true;
  }

  // Linked pairs — visible, rotatable shapes only.
  const pairs = [];
  if (cfg.linkPairs > 0) {
    const candidates = shuffle(
      [...Array(n).keys()].filter((i) => i !== source && !tiles[i].fog && !isSymmetric(tiles[i].base)),
      rnd,
    );
    for (let p = 0; p < cfg.linkPairs && candidates.length >= 2; p++) {
      const a = candidates.pop();
      const b = candidates.pop();
      tiles[a].link = p;
      tiles[b].link = p;
      pairs.push([a, b]);
    }
  }

  // Scramble. Tiles that land already-solved are re-rolled most of the time
  // so boards don't start half finished.
  const scrambleOne = () => {
    let r = Math.floor(rnd() * 4);
    if (r === 0 && rnd() < 0.75) r = 1 + Math.floor(rnd() * 3);
    return r;
  };
  for (let i = 0; i < n; i++) {
    if (tiles[i].link === -1) tiles[i].rot = scrambleOne();
  }
  for (const [a, b] of pairs) {
    const r = scrambleOne();
    tiles[a].rot = r;
    tiles[b].rot = r;
  }

  let par = computePar(tiles, pairs);
  if (par === 0) {
    // Tiny board landed solved: nudge the first non-symmetric free tile.
    const i = tiles.findIndex((t, k) => k !== source && t.link === -1 && !isSymmetric(t.base));
    if (i >= 0) tiles[i].rot = (tiles[i].rot + 1) % 4;
    par = computePar(tiles, pairs);
  }

  return {
    level: cfg.level,
    config: cfg,
    cols,
    rows,
    source,
    tiles,
    pairs,
    par,
    moveLimit: moveLimitFor(cfg, par),
  };
}

export function computePar(tiles, pairs) {
  let par = 0;
  for (const t of tiles) if (t.link === -1) par += tapsToSolve(t.base, t.rot);
  for (const [a, b] of pairs) {
    const A = tiles[a], B = tiles[b];
    let best = 0;
    for (let t = 0; t < 4; t++) {
      if (rotateMask(A.base, A.rot + t) === A.base && rotateMask(B.base, B.rot + t) === B.base) { best = t; break; }
    }
    par += best;
  }
  return par;
}
