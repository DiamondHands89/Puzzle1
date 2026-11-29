// Canvas board renderer.
//
// Tile art (glass tiles, light conduits, glowing nodes) is drawn once per
// size/theme into offscreen sprites — including the expensive shadow-blur
// glow — and each frame only blits and rotates sprites. This keeps 88-tile
// boards at a solid 60fps on low-end phones.

import { bitCount, DIRS, N, E, S, W } from '../core/generator.js';

const TAU = Math.PI * 2;
const ROT_MS = 170;
export const LINK_COLORS = ['#ff7ad9', '#ffd166', '#7aa8ff', '#9dff6a', '#ff9f43', '#b7a8ff', '#5ef2d6', '#ff6b6b'];

const easeOutBack = (t) => {
  const c1 = 1.7, c3 = c1 + 1;
  return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
};
const easeOutCubic = (t) => 1 - Math.pow(1 - t, 3);

export function hexToRgba(hex, a) {
  const h = hex.replace('#', '');
  const v = parseInt(h.length === 3 ? h.split('').map((c) => c + c).join('') : h, 16);
  return `rgba(${(v >> 16) & 255},${(v >> 8) & 255},${v & 255},${a})`;
}

function roundRect(ctx, x, y, w, h, r) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

const VEC = { [N]: [0, -1], [E]: [1, 0], [S]: [0, 1], [W]: [-1, 0] };

export class BoardRenderer {
  constructor(canvas, { onTap } = {}) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.onTap = onTap;
    this.puzzle = null;
    this.world = null;
    this.sprites = new Map();
    this.particles = [];
    this.ripples = [];
    this.celebration = null;
    this.inputEnabled = true;
    this.dpr = 1;
    canvas.addEventListener('pointerdown', (e) => this.handlePointer(e));
  }

  setPuzzle(puzzle, world) {
    const themeChanged = !this.world || this.world.accent !== world.accent;
    this.puzzle = puzzle;
    this.world = world;
    const n = puzzle.size;
    this.target = new Float64Array(n);
    this.from = new Float64Array(n);
    this.animStart = new Float64Array(n);
    this.appearAt = new Float64Array(n);
    this.twinPulse = new Float64Array(n);
    const now = performance.now();
    const sx = puzzle.source % puzzle.cols, sy = (puzzle.source / puzzle.cols) | 0;
    for (let i = 0; i < n; i++) {
      this.target[i] = this.from[i] = puzzle.tiles[i].rot;
      this.animStart[i] = 0;
      const x = i % puzzle.cols, y = (i / puzzle.cols) | 0;
      this.appearAt[i] = now + Math.hypot(x - sx, y - sy) * 38;
    }
    this.celebration = null;
    this.particles.length = 0;
    this.ripples.length = 0;
    if (themeChanged) this.sprites.clear();
    this.resize();
  }

  resize() {
    const rect = this.canvas.getBoundingClientRect();
    const dpr = Math.min(window.devicePixelRatio || 1, 3);
    this.dpr = dpr;
    this.w = rect.width;
    this.h = rect.height;
    this.canvas.width = Math.max(1, Math.round(rect.width * dpr));
    this.canvas.height = Math.max(1, Math.round(rect.height * dpr));
    if (!this.puzzle) return;
    const { cols, rows } = this.puzzle;
    const pad = 6;
    const s = Math.floor(Math.min((this.w - pad * 2) / cols, (this.h - pad * 2) / rows, 92));
    if (s !== this.s) this.sprites.clear();
    this.s = Math.max(16, s);
    this.ox = Math.round((this.w - cols * this.s) / 2);
    this.oy = Math.round((this.h - rows * this.s) / 2);
  }

  tileCenter(i) {
    const { cols } = this.puzzle;
    return [this.ox + (i % cols + 0.5) * this.s, this.oy + (((i / cols) | 0) + 0.5) * this.s];
  }

  handlePointer(e) {
    if (!this.puzzle || !this.inputEnabled) return;
    const rect = this.canvas.getBoundingClientRect();
    const x = e.clientX - rect.left - this.ox;
    const y = e.clientY - rect.top - this.oy;
    const c = Math.floor(x / this.s), r = Math.floor(y / this.s);
    if (c < 0 || r < 0 || c >= this.puzzle.cols || r >= this.puzzle.rows) return;
    e.preventDefault();
    this.onTap?.(r * this.puzzle.cols + c);
  }

  /** Animate tiles that just rotated by `steps` quarter turns. */
  rotate(indices, steps = 1, primary = -1) {
    const now = performance.now();
    for (const i of indices) {
      this.from[i] = this.displayAngle(i, now);
      this.target[i] += steps;
      this.animStart[i] = now;
      if (i !== primary) this.twinPulse[i] = now;
    }
    if (primary >= 0) {
      const [x, y] = this.tileCenter(primary);
      this.ripples.push({ x, y, start: now });
    }
  }

  displayAngle(i, now) {
    const t = Math.min(1, (now - this.animStart[i]) / ROT_MS);
    if (t >= 1) return this.target[i];
    return this.from[i] + (this.target[i] - this.from[i]) * easeOutBack(t);
  }

  sparkAt(i, color, count = 10) {
    const [x, y] = this.tileCenter(i);
    this.burst(x, y, color, count, this.s * 0.04);
  }

  burst(x, y, color, count, speed = 2.5) {
    for (let k = 0; k < count; k++) {
      const a = Math.random() * TAU;
      const v = speed * (0.4 + Math.random());
      this.particles.push({
        x, y,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - speed * 0.3,
        life: 0,
        max: 600 + Math.random() * 700,
        size: 1.2 + Math.random() * 2.6,
        color: Math.random() < 0.3 ? '#ffffff' : color,
      });
    }
  }

  /** Win wave rippling out from the core. Returns its duration in ms. */
  celebrate() {
    const p = this.puzzle;
    let maxDepth = 0;
    for (let i = 0; i < p.size; i++) maxDepth = Math.max(maxDepth, p.flowDepth[i]);
    const step = Math.max(28, Math.min(55, 900 / Math.max(1, maxDepth)));
    const nodes = [];
    for (let i = 0; i < p.size; i++) {
      if (bitCount(p.tiles[i].base) === 1) nodes.push({ i, at: p.flowDepth[i] * step, fired: false });
    }
    this.celebration = { start: performance.now(), step, nodes, finalFired: false, maxDepth };
    return maxDepth * step + 650;
  }

  // ── Sprites ───────────────────────────────────────────────────────────────

  sprite(key, draw) {
    let c = this.sprites.get(key);
    if (c) return c;
    const px = Math.ceil(this.s * this.dpr);
    c = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(px, px) : Object.assign(document.createElement('canvas'), { width: px, height: px });
    const g = c.getContext('2d');
    g.scale(px / this.s, px / this.s);
    draw(g, this.s);
    this.sprites.set(key, c);
    return c;
  }

  tileBg(state) {
    return this.sprite(`bg:${state}`, (g, s) => {
      const inset = s * 0.05, r = s * 0.2;
      const accent = this.world.accent;
      const grad = g.createLinearGradient(0, 0, 0, s);
      if (state === 'on') {
        grad.addColorStop(0, hexToRgba(accent, 0.2));
        grad.addColorStop(1, hexToRgba(accent, 0.06));
      } else if (state === 'lock') {
        grad.addColorStop(0, 'rgba(255,214,102,0.20)');
        grad.addColorStop(1, 'rgba(255,214,102,0.06)');
      } else {
        grad.addColorStop(0, 'rgba(255,255,255,0.085)');
        grad.addColorStop(1, 'rgba(255,255,255,0.025)');
      }
      roundRect(g, inset, inset, s - inset * 2, s - inset * 2, r);
      g.fillStyle = grad;
      g.fill();
      g.lineWidth = 1;
      g.strokeStyle = state === 'on' ? hexToRgba(accent, 0.32) : state === 'lock' ? 'rgba(255,214,102,0.45)' : 'rgba(255,255,255,0.08)';
      g.stroke();
      // Glass highlight along the top edge.
      roundRect(g, inset + 2, inset + 2, s - inset * 2 - 4, (s - inset * 2) * 0.42, r * 0.8);
      const hl = g.createLinearGradient(0, inset, 0, s * 0.5);
      hl.addColorStop(0, 'rgba(255,255,255,0.10)');
      hl.addColorStop(1, 'rgba(255,255,255,0)');
      g.fillStyle = hl;
      g.fill();
    });
  }

  fogSprite() {
    return this.sprite('fog', (g, s) => {
      const inset = s * 0.05, r = s * 0.2;
      roundRect(g, inset, inset, s - inset * 2, s - inset * 2, r);
      const grad = g.createRadialGradient(s * 0.35, s * 0.3, s * 0.05, s * 0.5, s * 0.5, s * 0.7);
      grad.addColorStop(0, 'rgba(220,230,255,0.22)');
      grad.addColorStop(1, 'rgba(140,160,220,0.08)');
      g.fillStyle = grad;
      g.fill();
      g.strokeStyle = 'rgba(220,230,255,0.16)';
      g.lineWidth = 1;
      g.stroke();
      g.save();
      g.clip();
      for (let k = 0; k < 14; k++) {
        const x = ((k * 37) % 100) / 100 * s, y = ((k * 61) % 100) / 100 * s;
        g.fillStyle = 'rgba(255,255,255,0.05)';
        g.beginPath();
        g.arc(x, y, s * (0.08 + (k % 3) * 0.04), 0, TAU);
        g.fill();
      }
      g.restore();
      g.fillStyle = 'rgba(255,255,255,0.42)';
      g.font = `700 ${Math.round(s * 0.36)}px ui-rounded, "SF Pro Rounded", system-ui, sans-serif`;
      g.textAlign = 'center';
      g.textBaseline = 'middle';
      g.fillText('?', s / 2, s / 2 + s * 0.02);
    });
  }

  pipeSprite(mask, on) {
    return this.sprite(`pipe:${mask}:${on ? 1 : 0}`, (g, s) => {
      const c = s / 2;
      const w = s * 0.165;
      const accent = this.world.accent;
      const degree = bitCount(mask);
      const path = () => {
        g.beginPath();
        for (const d of DIRS) {
          if (!(mask & d)) continue;
          const [vx, vy] = VEC[d];
          g.moveTo(c, c);
          g.lineTo(c + vx * c, c + vy * c);
        }
      };
      g.lineCap = 'butt';
      if (on) {
        g.shadowColor = accent;
        g.shadowBlur = s * 0.28;
        g.strokeStyle = hexToRgba(accent, 0.95);
        g.lineWidth = w;
        path(); g.stroke();
        g.fillStyle = accent;
        g.beginPath(); g.arc(c, c, w / 2, 0, TAU); g.fill();
        g.shadowBlur = 0;
        g.strokeStyle = 'rgba(255,255,255,0.85)';
        g.lineWidth = w * 0.34;
        path(); g.stroke();
        g.fillStyle = 'rgba(255,255,255,0.85)';
        g.beginPath(); g.arc(c, c, w * 0.17, 0, TAU); g.fill();
      } else {
        g.strokeStyle = 'rgba(0,0,0,0.28)';
        g.lineWidth = w + 3;
        path(); g.stroke();
        g.strokeStyle = 'rgba(205,215,245,0.30)';
        g.lineWidth = w;
        path(); g.stroke();
        g.fillStyle = 'rgba(205,215,245,0.30)';
        g.beginPath(); g.arc(c, c, w / 2, 0, TAU); g.fill();
      }
      if (degree === 1) {
        const r = s * 0.17;
        if (on) {
          g.shadowColor = accent;
          g.shadowBlur = s * 0.4;
          const rg = g.createRadialGradient(c, c, 0, c, c, r);
          rg.addColorStop(0, '#ffffff');
          rg.addColorStop(0.45, accent);
          rg.addColorStop(1, hexToRgba(accent, 0.6));
          g.fillStyle = rg;
          g.beginPath(); g.arc(c, c, r, 0, TAU); g.fill();
          g.shadowBlur = 0;
        } else {
          g.fillStyle = 'rgba(12,16,34,0.92)';
          g.beginPath(); g.arc(c, c, r, 0, TAU); g.fill();
          g.strokeStyle = 'rgba(205,215,245,0.45)';
          g.lineWidth = s * 0.035;
          g.beginPath(); g.arc(c, c, r * 0.92, 0, TAU); g.stroke();
          g.fillStyle = 'rgba(205,215,245,0.18)';
          g.beginPath(); g.arc(c, c, r * 0.4, 0, TAU); g.fill();
        }
      }
    });
  }

  // ── Frame ─────────────────────────────────────────────────────────────────

  frame(now, dt) {
    const ctx = this.ctx;
    const p = this.puzzle;
    if (!p) return;
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    ctx.clearRect(0, 0, this.w, this.h);
    const s = this.s;

    // Board plate.
    roundRect(ctx, this.ox - 6, this.oy - 6, p.cols * s + 12, p.rows * s + 12, s * 0.28);
    ctx.fillStyle = 'rgba(4,8,20,0.32)';
    ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.06)';
    ctx.lineWidth = 1;
    ctx.stroke();

    const cel = this.celebration;
    const celT = cel ? now - cel.start : 0;
    const bgOff = this.tileBg('off'), bgOn = this.tileBg('on'), bgLock = this.tileBg('lock');

    for (let i = 0; i < p.size; i++) {
      const t = p.tiles[i];
      const [cx, cy] = this.tileCenter(i);
      const appear = Math.min(1, Math.max(0, (now - this.appearAt[i]) / 320));
      if (appear <= 0) continue;
      let scale = easeOutBack(appear);
      const on = p.powered[i] === 1;

      let flash = 0;
      if (cel && on) {
        const at = p.flowDepth[i] * cel.step;
        const x = (celT - at) / 130;
        flash = Math.exp(-x * x);
        scale *= 1 + 0.09 * flash;
      }
      const tp = now - this.twinPulse[i];
      if (tp < 300) scale *= 1 + 0.07 * Math.sin((tp / 300) * Math.PI);

      ctx.save();
      ctx.translate(cx, cy);
      if (scale !== 1) ctx.scale(scale, scale);
      ctx.globalAlpha = Math.min(1, appear * 1.5);
      ctx.drawImage(t.locked ? bgLock : on ? bgOn : bgOff, -s / 2, -s / 2, s, s);

      const hidden = !t.revealed;
      const fogFade = t.fog && t.revealedAt ? Math.max(0, 1 - (Date.now() - t.revealedAt) / 450) : 0;

      if (!hidden) {
        ctx.save();
        ctx.rotate(this.displayAngle(i, now) * (Math.PI / 2));
        if (on) {
          const pulse = 0.82 + 0.18 * Math.sin(now * 0.0042 - p.flowDepth[i] * 0.65);
          ctx.globalAlpha *= pulse;
        }
        ctx.drawImage(this.pipeSprite(t.base, on), -s / 2, -s / 2, s, s);
        if (flash > 0.02) {
          ctx.globalCompositeOperation = 'lighter';
          ctx.globalAlpha = flash * 0.9;
          ctx.drawImage(this.pipeSprite(t.base, true), -s / 2, -s / 2, s, s);
        }
        ctx.restore();
      }
      if (hidden || fogFade > 0) {
        ctx.globalAlpha = hidden ? 1 : fogFade;
        const fs = hidden ? 1 : 1 + (1 - fogFade) * 0.25;
        ctx.drawImage(this.fogSprite(), (-s / 2) * fs, (-s / 2) * fs, s * fs, s * fs);
        ctx.globalAlpha = 1;
      }

      if (t.link >= 0) this.drawLinkBadge(ctx, s, LINK_COLORS[t.link % LINK_COLORS.length]);
      if (t.locked) this.drawLockBadge(ctx, s);
      ctx.restore();
    }

    this.drawCore(ctx, now, cel ? Math.max(0, 1 - celT / 500) : 0);
    this.drawRipples(ctx, now);
    this.updateCelebration(now);
    this.drawParticles(ctx, dt);
  }

  drawLinkBadge(ctx, s, color) {
    const x = -s * 0.3, y = -s * 0.3, r = s * 0.065;
    ctx.save();
    ctx.strokeStyle = color;
    ctx.lineWidth = Math.max(1.5, s * 0.03);
    ctx.shadowColor = color;
    ctx.shadowBlur = 6;
    ctx.beginPath(); ctx.arc(x - r * 0.55, y, r, 0, TAU); ctx.stroke();
    ctx.beginPath(); ctx.arc(x + r * 0.55, y, r, 0, TAU); ctx.stroke();
    ctx.shadowBlur = 0;
    const inset = s * 0.05;
    roundRect(ctx, -s / 2 + inset, -s / 2 + inset, s - inset * 2, s - inset * 2, s * 0.2);
    ctx.globalAlpha *= 0.6;
    ctx.lineWidth = 1.5;
    ctx.stroke();
    ctx.restore();
  }

  drawLockBadge(ctx, s) {
    const x = s * 0.3, y = s * 0.3, r = s * 0.075;
    ctx.save();
    ctx.fillStyle = '#ffd166';
    ctx.shadowColor = '#ffd166';
    ctx.shadowBlur = 8;
    ctx.beginPath();
    for (let k = 0; k < 10; k++) {
      const a = -Math.PI / 2 + (k * Math.PI) / 5;
      const rr = k % 2 ? r * 0.45 : r;
      ctx.lineTo(x + Math.cos(a) * rr, y + Math.sin(a) * rr);
    }
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  drawCore(ctx, now, burst) {
    const p = this.puzzle;
    const [cx, cy] = this.tileCenter(p.source);
    const s = this.s;
    const appear = Math.min(1, Math.max(0, (now - this.appearAt[p.source]) / 400));
    if (appear <= 0) return;
    const breathe = 1 + 0.05 * Math.sin(now * 0.003) + burst * 0.4;
    const r = s * 0.27 * breathe * easeOutBack(appear);
    const { accent, accent2 } = this.world;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const halo = ctx.createRadialGradient(cx, cy, 0, cx, cy, r * 2.4);
    halo.addColorStop(0, hexToRgba(accent, 0.45));
    halo.addColorStop(1, hexToRgba(accent, 0));
    ctx.fillStyle = halo;
    ctx.beginPath(); ctx.arc(cx, cy, r * 2.4, 0, TAU); ctx.fill();
    ctx.globalCompositeOperation = 'source-over';
    const orb = ctx.createRadialGradient(cx - r * 0.3, cy - r * 0.35, r * 0.05, cx, cy, r);
    orb.addColorStop(0, '#ffffff');
    orb.addColorStop(0.35, accent);
    orb.addColorStop(1, accent2);
    ctx.fillStyle = orb;
    ctx.beginPath(); ctx.arc(cx, cy, r, 0, TAU); ctx.fill();
    ctx.strokeStyle = 'rgba(255,255,255,0.75)';
    ctx.lineWidth = Math.max(1.5, s * 0.025);
    const spin = now * 0.0016;
    for (let k = 0; k < 3; k++) {
      const a = spin + (k * TAU) / 3;
      ctx.beginPath();
      ctx.arc(cx, cy, r * 1.32, a, a + 1.1);
      ctx.stroke();
    }
    ctx.restore();
  }

  drawRipples(ctx, now) {
    const s = this.s;
    ctx.save();
    for (let k = this.ripples.length - 1; k >= 0; k--) {
      const rp = this.ripples[k];
      const t = (now - rp.start) / 320;
      if (t >= 1) { this.ripples.splice(k, 1); continue; }
      ctx.strokeStyle = `rgba(255,255,255,${0.35 * (1 - t)})`;
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(rp.x, rp.y, s * (0.25 + 0.45 * easeOutCubic(t)), 0, TAU);
      ctx.stroke();
    }
    ctx.restore();
  }

  updateCelebration(now) {
    const cel = this.celebration;
    if (!cel) return;
    const t = now - cel.start;
    for (const node of cel.nodes) {
      if (!node.fired && t >= node.at) {
        node.fired = true;
        this.sparkAt(node.i, this.world.accent, 9);
      }
    }
    if (!cel.finalFired && t >= cel.maxDepth * cel.step + 120) {
      cel.finalFired = true;
      const [cx, cy] = this.tileCenter(this.puzzle.source);
      this.burst(cx, cy, this.world.accent2, 50, this.s * 0.09);
      this.burst(cx, cy, this.world.accent, 40, this.s * 0.06);
    }
  }

  drawParticles(ctx, dt) {
    if (!this.particles.length) return;
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    const k = dt / 16.67;
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const q = this.particles[i];
      q.life += dt;
      if (q.life >= q.max) { this.particles.splice(i, 1); continue; }
      q.vx *= Math.pow(0.97, k);
      q.vy = q.vy * Math.pow(0.97, k) + 0.04 * k;
      q.x += q.vx * k;
      q.y += q.vy * k;
      const a = 1 - q.life / q.max;
      ctx.globalAlpha = a;
      ctx.fillStyle = q.color;
      ctx.beginPath();
      ctx.arc(q.x, q.y, q.size * (0.6 + a * 0.6), 0, TAU);
      ctx.fill();
    }
    ctx.restore();
  }
}
