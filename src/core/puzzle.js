// Runtime puzzle state: taps, power propagation, fog reveal, win detection
// and hints. Pure logic — no DOM — so it can be unit tested in Node.

import { generateLevel, rotateMask, tapsToSolve, DIRS, DX, DY, OPP } from './generator.js';
import { starsFor, starThresholds } from './difficulty.js';

export class Puzzle {
  constructor(level) {
    this.level = level;
    this.parBonus = 0; // bought with coins; survives restarts of this level
    this.reset();
  }

  reset() {
    const g = generateLevel(this.level);
    this.cols = g.cols;
    this.rows = g.rows;
    this.source = g.source;
    this.config = g.config;
    this.par = g.par;
    this.baseMoveLimit = g.moveLimit;
    this.moveLimit = g.moveLimit == null ? null : g.moveLimit + this.parBonus;
    this.pairs = g.pairs;
    this.tiles = g.tiles.map((t) => ({ ...t, locked: false, revealed: !t.fog }));
    this.moves = 0;
    this.hintsUsed = 0;
    this.solved = false;
    this.powered = new Uint8Array(this.tiles.length);
    this.flowDepth = new Int32Array(this.tiles.length);
    this.update();
  }

  get size() { return this.tiles.length; }

  mask(i) {
    const t = this.tiles[i];
    return rotateMask(t.base, t.rot);
  }

  neighbor(i, dir) {
    const x = (i % this.cols) + DX[dir];
    const y = ((i / this.cols) | 0) + DY[dir];
    if (x < 0 || y < 0 || x >= this.cols || y >= this.rows) return -1;
    return y * this.cols + x;
  }

  /** Indices that rotate together with tile i (itself plus its twin). */
  group(i) {
    const t = this.tiles[i];
    if (t.link === -1) return [i];
    const pair = this.pairs[t.link];
    return pair ? [...pair] : [i];
  }

  get movesLeft() {
    return this.moveLimit == null ? Infinity : Math.max(0, this.moveLimit - this.moves);
  }

  get outOfMoves() {
    return !this.solved && this.moveLimit != null && this.moves >= this.moveLimit;
  }

  /**
   * Rotate tile i clockwise. Returns { rotated, newlyPowered } or null if the
   * tap was ignored (locked, solved, or out of moves).
   */
  tap(i) {
    if (this.solved || i < 0 || i >= this.size) return null;
    if (this.tiles[i].locked) return null;
    if (this.outOfMoves) return null;
    const rotated = this.group(i);
    for (const k of rotated) this.tiles[k].rot = (this.tiles[k].rot + 1) % 4;
    this.moves++;
    const before = this.poweredCount;
    this.update();
    return { rotated, newlyPowered: Math.max(0, this.poweredCount - before) };
  }

  addMoves(n) {
    if (this.moveLimit != null) this.moveLimit += n;
  }

  /** Size of one par boost: a quarter of par, at least 3 moves. */
  get parStep() {
    return Math.max(3, Math.ceil(this.par * 0.25));
  }

  /** The par that star ratings are measured against. */
  get targetPar() {
    return this.par + this.parBonus;
  }

  /**
   * Raise the target par (easier stars). The move limit, if any, grows by the
   * same amount so the new 3★ target is always reachable.
   */
  raisePar(n = this.parStep) {
    this.parBonus += n;
    if (this.moveLimit != null) this.moveLimit += n;
    return n;
  }

  /** Recompute which tiles are lit, BFS depth of the light, and fog reveal. */
  update() {
    const n = this.size;
    this.powered.fill(0);
    this.flowDepth.fill(-1);
    const queue = [this.source];
    this.powered[this.source] = 1;
    this.flowDepth[this.source] = 0;
    let count = 1;
    while (queue.length) {
      const c = queue.shift();
      const m = this.mask(c);
      for (const d of DIRS) {
        if (!(m & d)) continue;
        const nb = this.neighbor(c, d);
        if (nb < 0 || this.powered[nb]) continue;
        if (!(this.mask(nb) & OPP[d])) continue;
        this.powered[nb] = 1;
        this.flowDepth[nb] = this.flowDepth[c] + 1;
        count++;
        queue.push(nb);
      }
    }
    this.poweredCount = count;

    // Fog lifts when light reaches the tile or a lit tile points into it.
    for (let i = 0; i < n; i++) {
      if (!this.powered[i]) continue;
      const t = this.tiles[i];
      if (!t.revealed) { t.revealed = true; t.revealedAt = Date.now(); }
      const m = this.mask(i);
      for (const d of DIRS) {
        if (!(m & d)) continue;
        const nb = this.neighbor(i, d);
        if (nb >= 0 && !this.tiles[nb].revealed) {
          this.tiles[nb].revealed = true;
          this.tiles[nb].revealedAt = Date.now();
        }
      }
    }

    this.solved = count === n && this.allConnectionsMatched();
    return this.solved;
  }

  allConnectionsMatched() {
    for (let i = 0; i < this.size; i++) {
      const m = this.mask(i);
      for (const d of DIRS) {
        if (!(m & d)) continue;
        const nb = this.neighbor(i, d);
        if (nb < 0 || !(this.mask(nb) & OPP[d])) return false;
      }
    }
    return true;
  }

  /** Is tile i currently in its intended-solution orientation? */
  isCorrect(i) {
    return this.mask(i) === this.tiles[i].base;
  }

  /**
   * Snap the most useful wrong tile into place and lock it.
   * Prefers tiles closest to the core so the hint extends the lit network.
   * Returns { tiles: [{index, taps}] } or null when nothing is left to hint.
   */
  hint() {
    if (this.solved) return null;
    let best = -1;
    let bestScore = Infinity;
    for (let i = 0; i < this.size; i++) {
      const t = this.tiles[i];
      if (t.locked || this.isCorrect(i)) continue;
      // Favour tiles adjacent to the lit network, then shallow tree depth.
      let touchesLight = false;
      for (const d of DIRS) {
        const nb = this.neighbor(i, d);
        if (nb >= 0 && this.powered[nb]) { touchesLight = true; break; }
      }
      const score = (touchesLight ? 0 : 1000) + t.depth;
      if (score < bestScore) { bestScore = score; best = i; }
    }
    if (best < 0) return null;

    const group = this.group(best);
    const lead = this.tiles[best];
    let taps = tapsToSolve(lead.base, lead.rot);
    if (group.length > 1) {
      for (let t = 0; t < 4; t++) {
        if (group.every((k) => rotateMask(this.tiles[k].base, this.tiles[k].rot + t) === this.tiles[k].base)) { taps = t; break; }
      }
    }
    const out = [];
    for (const k of group) {
      const t = this.tiles[k];
      t.rot = (t.rot + taps) % 4;
      t.locked = true;
      t.revealed = true;
      out.push({ index: k, taps });
    }
    this.hintsUsed++;
    this.update();
    return { tiles: out };
  }

  get stars() { return starsFor(this.moves, this.targetPar); }
  get thresholds() { return starThresholds(this.targetPar); }
}
