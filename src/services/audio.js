// Procedural sound effects via WebAudio — no audio assets to ship or license.
// A gentle feedback delay gives everything a shimmery, "glassy" tail.

const PENTATONIC = [0, 2, 4, 7, 9];

function noteFreq(semitonesFromA4) {
  return 440 * Math.pow(2, semitonesFromA4 / 12);
}

export class Sfx {
  constructor() {
    this.ctx = null;
    this.enabled = true;
    this.chain = 0;
  }

  unlock() {
    if (!this.ctx) {
      const AC = window.AudioContext || window.webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.55;
      const delay = this.ctx.createDelay(1);
      delay.delayTime.value = 0.17;
      const fb = this.ctx.createGain();
      fb.gain.value = 0.28;
      const wet = this.ctx.createGain();
      wet.gain.value = 0.32;
      const lp = this.ctx.createBiquadFilter();
      lp.type = 'lowpass';
      lp.frequency.value = 3200;
      this.master.connect(this.ctx.destination);
      this.master.connect(delay);
      delay.connect(lp);
      lp.connect(fb);
      fb.connect(delay);
      lp.connect(wet);
      wet.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
  }

  tone(freq, dur, { type = 'sine', vol = 0.15, attack = 0.004, glide = 0, delay = 0 } = {}) {
    if (!this.enabled || !this.ctx) return;
    const t0 = this.ctx.currentTime + delay;
    const osc = this.ctx.createOscillator();
    const g = this.ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t0);
    if (glide) osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * glide), t0 + dur);
    g.gain.setValueAtTime(0.0001, t0);
    g.gain.exponentialRampToValueAtTime(vol, t0 + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
    osc.connect(g);
    g.connect(this.master);
    osc.start(t0);
    osc.stop(t0 + dur + 0.05);
  }

  tap() {
    this.tone(620 + Math.random() * 80, 0.07, { type: 'triangle', vol: 0.07, glide: 0.7 });
  }

  blocked() {
    this.tone(180, 0.12, { type: 'square', vol: 0.03, glide: 0.8 });
  }

  connect(step = 0) {
    // Rising pentatonic run as the network grows.
    const deg = step % PENTATONIC.length;
    const oct = Math.floor(step / PENTATONIC.length) % 3;
    const f = noteFreq(PENTATONIC[deg] + 12 * oct + 3);
    this.tone(f, 0.35, { vol: 0.09 });
    this.tone(f * 2, 0.25, { vol: 0.025, type: 'triangle' });
  }

  win() {
    const seq = [0, 4, 7, 12, 16, 19, 24];
    seq.forEach((s, i) => {
      this.tone(noteFreq(s + 3), 0.6, { vol: 0.1, delay: i * 0.075 });
      this.tone(noteFreq(s + 15), 0.4, { vol: 0.03, type: 'triangle', delay: i * 0.075 });
    });
  }

  fail() {
    this.tone(330, 0.5, { type: 'triangle', vol: 0.08, glide: 0.5 });
    this.tone(247, 0.6, { type: 'sine', vol: 0.06, glide: 0.5, delay: 0.12 });
  }

  coin() {
    this.tone(1318, 0.09, { type: 'square', vol: 0.025 });
    this.tone(1760, 0.22, { type: 'square', vol: 0.025, delay: 0.07 });
  }

  click() {
    this.tone(880, 0.05, { type: 'sine', vol: 0.05 });
  }

  hint() {
    [0, 7, 12].forEach((s, i) => this.tone(noteFreq(s + 10), 0.3, { vol: 0.07, delay: i * 0.05 }));
  }
}
