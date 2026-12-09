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

  // Музыка, сгенерированная на лету. track — стиль, bpm — темп,
  // offset — с какой секунды песни начать (после паузы бит остаётся в такт с игрой).
  startMusic(track = 'run', bpm = 124, offset = 0) {
    if (!this.enabled || this.musicTimer) return;
    const ctx = this._ensure();
    const step = 60 / bpm / 4; // шестнадцатые
    const style = TRACKS[track] || TRACKS.run;
    const t0 = ctx.currentTime + 0.06 - offset; // момент «нулевой» секунды песни
    let n = Math.max(0, Math.ceil(offset / step - 1e-6));
    this.music = { t0, bpm, track };
    const sched = () => {
      let next = t0 + n * step;
      while (next < ctx.currentTime + 0.25) {
        if (next >= ctx.currentTime - 0.01) style(this, n, next, step);
        n++; next = t0 + n * step;
      }
    };
    sched();
    this.musicTimer = setInterval(sched, 50);
  }

  // Текущая секунда песни по часам звуковой карты (null, если музыка не играет)
  songTime() {
    if (!this.musicTimer || !this.music || !this.ctx) return null;
    return this.ctx.currentTime - this.music.t0;
  }

  _kick(t, vol = 0.5) {
    const ctx = this.ctx; const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'sine'; o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
    o.connect(g).connect(this.master); o.start(t); o.stop(t + 0.32);
  }
  _snare(t, vol = 0.18, tone = 1800) {
    const ctx = this.ctx;
    const s = ctx.createBufferSource(); s.buffer = this._noiseLong || (this._noiseLong = this._makeNoise(0.25));
    const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = tone; f.Q.value = 0.8;
    const g = ctx.createGain(); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.18);
    s.connect(f).connect(g).connect(this.master); s.start(t);
  }
  _makeNoise(sec) {
    const ctx = this.ctx; const b = ctx.createBuffer(1, ctx.sampleRate * sec, ctx.sampleRate); const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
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
  stopMusic() { clearInterval(this.musicTimer); this.musicTimer = null; this.music = null; }
  setEnabled(v) { this.enabled = v; if (!v) this.stopMusic(); }
}

// Стили музыки. Каждая функция ставит в очередь звуки одной шестнадцатой n на время t.
const midi = (m) => 440 * Math.pow(2, (m - 69) / 12);
export const TRACKS = {
  // забег: синтвейв — бас, арпеджио, хай-хэт
  run(snd, n, t, step) {
    const bass = [55, 55, 65.4, 49];
    const arp = [0, 7, 12, 15, 12, 7, 3, 7];
    const bar = Math.floor(n / 16) % 4, s = n % 16, root = bass[bar];
    if (s % 4 === 0) snd._at(root, step * 3, 'sawtooth', 0.07, t);
    if (s % 2 === 0) snd._at(root * 4 * Math.pow(2, arp[(n / 2) % 8 | 0] / 12), step * 1.5, 'square', 0.025, t);
    snd._hat(t, s % 4 === 2 ? 0.05 : 0.02);
  },
  // Sunset Move: мягкий бит, тёплые аккорды и арпеджио
  sunset(snd, n, t, step) {
    const prog = [[57, 60, 64], [53, 57, 60], [48, 52, 55], [55, 59, 62]];
    const bar = Math.floor(n / 16) % 4, s = n % 16, ch = prog[bar];
    if (s === 0 || s === 8) snd._kick(t, 0.45);
    if (s === 4 || s === 12) snd._snare(t, 0.12, 1500);
    if (s % 2 === 0) snd._hat(t, s % 4 === 2 ? 0.04 : 0.015);
    if (s === 0) ch.forEach((m) => snd._at(midi(m), step * 14, 'triangle', 0.035, t));
    if (s % 2 === 0) snd._at(midi(ch[(n / 2) % 3 | 0] + 12), step * 1.6, 'sine', 0.04, t);
    if (s % 4 === 0) snd._at(midi(ch[0] - 24), step * 3, 'sawtooth', 0.05, t);
  },
  // Power Hit: ровная бочка на каждую долю, хлёсткий малый, плотный бас
  power(snd, n, t, step) {
    const roots = [40, 40, 43, 38];
    const bar = Math.floor(n / 16) % 4, s = n % 16, r = roots[bar];
    if (s % 4 === 0) snd._kick(t, 0.6);
    if (s === 4 || s === 12) snd._snare(t, 0.22, 2200);
    snd._hat(t, s % 4 === 2 ? 0.06 : 0.02);
    if (s % 2 === 1) snd._at(midi(r), step * 1.2, 'sawtooth', 0.07, t);
    if (s === 0 || s === 6 || s === 10) snd._at(midi(r + 24), step * 2, 'square', 0.03, t);
  },
  // Energetic Flow: хаус — бас между долями, хлопки, аккордовые «стэбы»
  flow(snd, n, t, step) {
    const prog = [[50, 53, 57], [46, 50, 53], [48, 52, 55], [45, 48, 52]];
    const bar = Math.floor(n / 16) % 4, s = n % 16, ch = prog[bar];
    if (s % 4 === 0) snd._kick(t, 0.5);
    if (s % 4 === 2) { snd._at(midi(ch[0] - 12), step * 1.8, 'sawtooth', 0.07, t); snd._hat(t, 0.05); }
    if (s === 4 || s === 12) snd._snare(t, 0.16, 1200);
    if (s === 3 || s === 10) ch.forEach((m) => snd._at(midi(m + 12), step * 1.2, 'square', 0.02, t));
  },
};
