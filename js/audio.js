// Звуки и музыка, сгенерированные в браузере (без внешних файлов).

export class Sound {
  constructor() { this.ctx = null; this.enabled = true; this.musicTimer = null; }

  _ensure() {
    if (!this.ctx) {
      this.ctx = new (window.AudioContext || window.webkitAudioContext)();
      this.master = this.ctx.createGain(); this.master.gain.value = 0.5; this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') this.ctx.resume();
    return this.ctx;
  }

  _tone(freq, dur, { type = 'sine', vol = 0.3, slide = 0, when = 0 } = {}) {
    if (!this.enabled) return;
    const ctx = this._ensure(); const t = ctx.currentTime + when;
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }

  play(name) {
    switch (name) {
      case 'coin': this._tone(1320, 0.08, { type: 'square', vol: 0.08 }); this._tone(1760, 0.12, { type: 'square', vol: 0.08, when: 0.06 }); break;
      case 'jump': this._tone(300, 0.25, { type: 'triangle', vol: 0.2, slide: 2.5 }); break;
      case 'duck': this._tone(500, 0.2, { type: 'triangle', vol: 0.15, slide: 0.4 }); break;
      case 'lane': this._tone(700, 0.06, { type: 'sine', vol: 0.08 }); break;
      case 'hit': this._tone(140, 0.4, { type: 'sawtooth', vol: 0.25, slide: 0.5 }); break;
      case 'crash': this._tone(200, 0.8, { type: 'sawtooth', vol: 0.3, slide: 0.25 }); break;
      case 'beep': this._tone(660, 0.15, { type: 'square', vol: 0.12 }); break;
      case 'go': this._tone(990, 0.35, { type: 'square', vol: 0.14 }); break;
      case 'finish': [523, 659, 784, 1047].forEach((f, i) => this._tone(f, 0.25, { type: 'square', vol: 0.12, when: i * 0.12 })); break;
    }
  }

  // Простой синтвейв-луп: бас + арпеджио + хай-хэт, 124 BPM
  startMusic() {
    if (!this.enabled || this.musicTimer) return;
    const ctx = this._ensure();
    const step = 60 / 124 / 4; // шестнадцатые
    const bass = [55, 55, 65.4, 49];
    const arp = [0, 7, 12, 15, 12, 7, 3, 7];
    let n = 0, next = ctx.currentTime + 0.1;
    const sched = () => {
      while (next < ctx.currentTime + 0.25) {
        const bar = Math.floor(n / 16) % 4, s = n % 16;
        const root = bass[bar];
        if (s % 4 === 0) this._at(root, step * 3, 'sawtooth', 0.07, next);
        if (s % 2 === 0) this._at(root * 4 * Math.pow(2, arp[(n / 2) % 8 | 0] / 12), step * 1.5, 'square', 0.025, next);
        this._hat(next, s % 4 === 2 ? 0.05 : 0.02);
        n++; next += step;
      }
    };
    this.musicTimer = setInterval(sched, 60);
  }
  _at(freq, dur, type, vol, t) {
    const ctx = this.ctx; const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = type; o.frequency.value = freq;
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + dur + 0.02);
  }
  _hat(t, vol) {
    const ctx = this.ctx;
    if (!this._noise) {
      const b = ctx.createBuffer(1, ctx.sampleRate * 0.05, ctx.sampleRate); const d = b.getChannelData(0);
      for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
      this._noise = b;
    }
    const s = ctx.createBufferSource(); s.buffer = this._noise;
    const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = 7000;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.04);
    s.connect(f).connect(g).connect(this.master); s.start(t);
  }
  stopMusic() { clearInterval(this.musicTimer); this.musicTimer = null; }
  setEnabled(v) { this.enabled = v; if (!v) this.stopMusic(); }
}
