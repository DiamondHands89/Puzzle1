// Full-screen animated backdrop: a slow colour-shifting gradient per world
// with drifting bokeh lights. Cross-fades smoothly when the world changes.

import { hexToRgba } from './board.js';

const lerp = (a, b, t) => a + (b - a) * t;
const hex = (h) => {
  const v = parseInt(h.slice(1), 16);
  return [(v >> 16) & 255, (v >> 8) & 255, v & 255];
};
const mix = (a, b, t) => a.map((x, i) => Math.round(lerp(x, b[i], t)));
const css = ([r, g, b]) => `rgb(${r},${g},${b})`;

export class Ambient {
  constructor(canvas) {
    this.canvas = canvas;
    this.ctx = canvas.getContext('2d');
    this.orbs = [];
    this.from = null;
    this.to = null;
    this.blendStart = 0;
    this.resize();
    for (let k = 0; k < 16; k++) this.orbs.push(this.spawn(true));
  }

  setWorld(world) {
    const next = { bg: world.bg.map(hex), accent: world.accent, accent2: world.accent2 };
    if (!this.to) {
      this.from = this.to = next;
    } else {
      this.from = this.current();
      this.to = next;
    }
    this.blendStart = performance.now();
  }

  current() {
    const t = this.blendT();
    return {
      bg: this.from.bg.map((c, i) => mix(c, this.to.bg[i], t)),
      accent: t < 0.5 ? this.from.accent : this.to.accent,
      accent2: t < 0.5 ? this.from.accent2 : this.to.accent2,
    };
  }

  blendT() {
    return Math.min(1, (performance.now() - this.blendStart) / 1200);
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.dpr = dpr;
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
  }

  spawn(initial = false) {
    return {
      x: Math.random(),
      y: initial ? Math.random() : 1.15,
      r: 30 + Math.random() * 110,
      vy: -(0.00002 + Math.random() * 0.00005),
      vx: (Math.random() - 0.5) * 0.00002,
      a: 0.05 + Math.random() * 0.12,
      hue: Math.random() < 0.5 ? 0 : 1,
      phase: Math.random() * 6.28,
    };
  }

  frame(now, dt) {
    if (!this.to) return;
    const ctx = this.ctx;
    const { w, h } = this;
    const col = this.current();
    ctx.setTransform(this.dpr, 0, 0, this.dpr, 0, 0);
    const drift = Math.sin(now * 0.00015) * 0.15;
    const g = ctx.createLinearGradient(w * (0.2 + drift), 0, w * (0.8 - drift), h);
    g.addColorStop(0, css(col.bg[0]));
    g.addColorStop(0.55, css(col.bg[1]));
    g.addColorStop(1, css(col.bg[2]));
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, w, h);

    ctx.globalCompositeOperation = 'lighter';
    for (let k = 0; k < this.orbs.length; k++) {
      const o = this.orbs[k];
      o.y += o.vy * dt;
      o.x += o.vx * dt + Math.sin(now * 0.0004 + o.phase) * 0.00008;
      if (o.y < -0.2) this.orbs[k] = this.spawn();
      const x = o.x * w, y = o.y * h;
      const color = o.hue ? col.accent2 : col.accent;
      const rg = ctx.createRadialGradient(x, y, 0, x, y, o.r);
      const tw = o.a * (0.75 + 0.25 * Math.sin(now * 0.001 + o.phase));
      rg.addColorStop(0, hexToRgba(color, tw));
      rg.addColorStop(1, hexToRgba(color, 0));
      ctx.fillStyle = rg;
      ctx.beginPath();
      ctx.arc(x, y, o.r, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalCompositeOperation = 'source-over';

    // Soft vignette for depth.
    const v = ctx.createRadialGradient(w / 2, h * 0.45, Math.min(w, h) * 0.3, w / 2, h / 2, Math.max(w, h) * 0.8);
    v.addColorStop(0, 'rgba(0,0,0,0)');
    v.addColorStop(1, 'rgba(0,0,0,0.45)');
    ctx.fillStyle = v;
    ctx.fillRect(0, 0, w, h);
  }
}
