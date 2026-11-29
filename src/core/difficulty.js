// Difficulty curve for an endless level sequence.
//
// Two phases:
//
//  Gentle (levels 1–500): small boards only, 3×3 → 3×4 → 4×4 → 4×5, long
//    winding paths, no move limit, no fog, no linked tiles. Everything here is
//    easier than the 4×6 board that used to appear at level 3, which players
//    found to be a wall.
//
//  Growth (501+): the board keeps growing (up to 8×11) and the network gets
//    branchier, one curve unit every SLOW levels. New mechanics arrive spaced
//    hundreds of levels apart:
//      620   move limit   (generous at first, then tightens)
//      860   fog tiles    (shape hidden until light reaches them)
//     1260   linked tiles (rotating one rotates its twin)
//
// Every knob keeps rising but approaches a playable ceiling, so level
// 100,000 is still solvable on a phone. Each 10-level world ends with a boss
// that is a step harder (bonus coins, a natural spot for interstitials).

export const LEVELS_PER_WORLD = 10;

/** Last level of the gentle phase. */
export const GENTLE_END = 500;
/** Levels per curve unit in the growth phase. */
const SLOW = 40;

/** Level at which each mechanic is introduced. */
export const MECHANICS = {
  moveLimit: 620,
  fog: 860,
  links: 1260,
};

/** The same thresholds in curve units (d), used by the knob formulas. */
const MECH_D = { moveLimit: 6, fog: 12, links: 22 };

/** Gentle-phase board ladder: [first level, cols, rows]. */
const GENTLE_BOARDS = [
  [1, 3, 3],
  [11, 3, 4],
  [61, 4, 4],
  [201, 4, 5],
];

export const WORLDS = [
  { name: 'Aurora',   accent: '#5ef2d6', accent2: '#7aa8ff', bg: ['#071526', '#0d2a45', '#06343d'] },
  { name: 'Nebula',   accent: '#c58bff', accent2: '#ff7ad9', bg: ['#120a2a', '#2a1150', '#3a0d3f'] },
  { name: 'Ember',    accent: '#ffb35c', accent2: '#ff6b6b', bg: ['#1f0b0b', '#3b1410', '#2d1a06'] },
  { name: 'Lagoon',   accent: '#4fd8ff', accent2: '#5effa8', bg: ['#04192a', '#06304a', '#053a35'] },
  { name: 'Sakura',   accent: '#ff9ec7', accent2: '#ffd27a', bg: ['#220c1d', '#3d1433', '#2b1530'] },
  { name: 'Verdant',  accent: '#9dff6a', accent2: '#3ee0b0', bg: ['#08180c', '#10301a', '#0b2a24'] },
  { name: 'Solar',    accent: '#ffe066', accent2: '#ff9f43', bg: ['#1c1405', '#35250a', '#2e1405'] },
  { name: 'Glacier',  accent: '#a8e6ff', accent2: '#b7a8ff', bg: ['#0a1422', '#14263d', '#1a1d3d'] },
];

const ROMAN = ['', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
function roman(n) {
  if (n < ROMAN.length) return ROMAN[n];
  return String(n);
}

export function worldFor(level) {
  const index = Math.floor((Math.max(1, level) - 1) / LEVELS_PER_WORLD);
  const base = WORLDS[index % WORLDS.length];
  const cycle = Math.floor(index / WORLDS.length);
  return {
    ...base,
    index,
    number: index + 1,
    name: cycle > 0 ? `${base.name} ${roman(cycle + 1)}` : base.name,
  };
}

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));

export function isBossLevel(level) {
  return level % LEVELS_PER_WORLD === 0;
}

/**
 * Curve position in the units the knob formulas use. d = 3 is the board
 * that used to be level 3 (4×6); the growth phase starts just above it.
 */
export function effectiveDifficulty(level) {
  const L = Math.max(1, Math.floor(level));
  if (L <= GENTLE_END) return (3 * (L - 1)) / GENTLE_END;
  return 3 + (L - GENTLE_END - 1) / SLOW + (isBossLevel(L) ? 2 : 0);
}

function gentleConfig(L) {
  const boss = isBossLevel(L);
  let idx = 0;
  for (let k = 0; k < GENTLE_BOARDS.length; k++) if (L >= GENTLE_BOARDS[k][0]) idx = k;
  if (boss) idx = Math.min(idx + 1, GENTLE_BOARDS.length - 1); // bosses peek one size ahead
  const [, cols, rows] = GENTLE_BOARDS[idx];
  const t = (L - 1) / (GENTLE_END - 1);
  return {
    level: L,
    difficulty: effectiveDifficulty(L),
    cols,
    rows,
    // 0.15 → 0.24: long winding paths with few junctions.
    branch: Math.min(0.24, 0.15 + 0.09 * t + (boss ? 0.02 : 0)),
    crossChance: 0.05,
    fogRatio: 0,
    linkPairs: 0,
    moveFactor: null,
    moveSlack: 0,
    boss,
  };
}

export function difficultyFor(level) {
  const L = Math.max(1, Math.floor(level));
  if (L <= GENTLE_END) return gentleConfig(L);
  const d = effectiveDifficulty(L);

  const cols = clamp(3 + Math.floor(Math.sqrt(d) * 0.72), 4, 8);
  const rows = clamp(Math.round(cols * 1.38), 6, 11);

  // Probability that the tree grower branches from a random existing cell
  // instead of extending the newest one. Higher → more junctions → harder.
  const branch = 0.2 + 0.68 * (1 - Math.exp(-d / 45));

  // Chance a node with 3 links may grow a 4th (crosses are rotation-invariant
  // and therefore "free", so they stay rare).
  const crossChance = 0.12;

  const fogRatio = L >= MECHANICS.fog ? 0.06 + 0.52 * (1 - Math.exp(-Math.max(0, d - MECH_D.fog) / 70)) : 0;

  const linkPairs = L >= MECHANICS.links ? 1 + Math.floor(7 * (1 - Math.exp(-Math.max(0, d - MECH_D.links) / 55))) : 0;

  // Move limit = ceil(par × factor) + slack. Factor decays from ~2.8 toward 1.1.
  let moveFactor = null;
  let moveSlack = 0;
  if (L >= MECHANICS.moveLimit) {
    moveFactor = 1.1 + 1.7 * Math.exp(-Math.max(0, d - MECH_D.moveLimit) / 32);
    moveSlack = Math.max(2, Math.round(6 - d / 15));
    if (isBossLevel(L)) moveSlack += 2; // bosses are big; don't make them cruel
  }

  return {
    level: L,
    difficulty: d,
    cols,
    rows,
    branch,
    crossChance,
    fogRatio,
    linkPairs,
    moveFactor,
    moveSlack,
    boss: isBossLevel(L),
  };
}

export function moveLimitFor(cfg, par) {
  if (cfg.moveFactor == null) return null;
  return Math.ceil(par * cfg.moveFactor) + cfg.moveSlack;
}

/** Star thresholds in moves (≤ three → 3★, ≤ two → 2★, else 1★). */
export function starThresholds(par) {
  return {
    three: Math.ceil(par * 1.15) + 1,
    two: Math.ceil(par * 1.6) + 3,
  };
}

export function starsFor(moves, par) {
  const t = starThresholds(par);
  if (moves <= t.three) return 3;
  if (moves <= t.two) return 2;
  return 1;
}

export function coinsFor(level, stars) {
  return 8 + stars * 4 + Math.floor(level / 5) + (isBossLevel(level) ? 15 : 0);
}
