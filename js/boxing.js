// BoxBeat: бокс под музыку. Мишени летят к игроку в такт: левая рука,
// правая рука, присесть под балкой, перепрыгнуть низкую планку.
// Чистая логика без графики: время в секундах, мишень попадает в зону удара
// ровно в момент своего бита.

import { mulberry32 } from './game.js';

// Сложность задаёт темп музыки, частоту мишеней и время их полёта
export const BOX_LEVELS = {
  easy: { bpm: 96, every: 2, density: 0.75, travel: 2.4, specials: 0.1 },
  medium: { bpm: 112, every: 1, density: 0.6, travel: 2.0, specials: 0.14 },
  hard: { bpm: 128, every: 1, density: 0.8, travel: 1.7, specials: 0.16 },
};

export const WINDOW_PERFECT = 0.12; // с от бита: «Идеально»
export const WINDOW_GOOD = 0.25;    // с от бита: «Хорошо»
const LEAD_IN = 4;                  // битов тишины перед первой мишенью
const KEEP_AFTER = 0.7;             // с, сколько мишень видна после бита

// Связки ударов: L — левой, R — правой
const COMBOS = [['L'], ['R'], ['L', 'R'], ['R', 'L'], ['L', 'L', 'R'], ['R', 'R', 'L'], ['L', 'R', 'L', 'R']];

export class BoxingGame {
  constructor({ mode = 'training', durationSec = 180, level = 'medium', seed = 1, lives = 5, onEvent = () => {} } = {}) {
    this.mode = mode; this.durationSec = durationSec; this.onEvent = onEvent;
    this.levelName = BOX_LEVELS[level] ? level : 'medium';
    this.L = BOX_LEVELS[this.levelName];
    this.beat = 60 / this.L.bpm;
    this.rng = mulberry32(seed);
    this.time = 0; this.over = false;
    this.targets = []; this.nextId = 1;
    this.nextBeat = LEAD_IN; // номер следующего бита для генерации
    this.queue = [];         // ударные связки, которые ещё не разложены по битам
    this.score = 0; this.combo = 0; this.maxCombo = 0;
    this.hits = 0; this.perfect = 0; this.misses = 0; this.punches = 0; this.ducks = 0; this.jumps = 0;
    this.lives = lives; this.maxLives = lives;
    this.squatUntil = -1; this.airUntil = -1; this.squatting = false; this.airborne = false;
    this.lastPunch = { L: -1e9, R: -1e9 };
    this.levelSum = 0;
  }

  get multiplier() { return 1 + Math.min(7, Math.floor(this.combo / 5)); }

  // Интенсивность 0..1 для подсчёта калорий и плавного старта
  get intensity() {
    if (this.mode !== 'training') return Math.min(1, 0.6 + this.time / 120);
    const p = this.time / this.durationSec;
    return p < 0.15 ? 0.6 + (p / 0.15) * 0.4 : p > 0.92 ? 0.7 : 1;
  }

  _spawnUpTo(horizon) {
    const r = this.rng;
    while (this.nextBeat * this.beat < horizon) {
      const b = this.nextBeat;
      if (!this.queue.length) {
        const dens = this.L.density * (0.75 + 0.25 * this.intensity);
        if (r() > dens) { this.nextBeat += this.L.every; continue; }
        if (r() < this.L.specials) {
          // присед или прыжок: свободный бит до и после
          this.queue.push(r() < 0.6 ? 'duck' : 'jump', null);
          this.nextBeat += 1;
          continue;
        } else this.queue.push(...COMBOS[Math.floor(r() * COMBOS.length)], null);
      }
      const kind = this.queue.shift();
      if (kind) this.targets.push({ id: this.nextId++, kind, t: b * this.beat, result: null, quality: null });
      this.nextBeat += kind === 'duck' || kind === 'jump' ? 2 : this.L.every;
    }
  }

  // Время до бита мишени в долях полёта: 1 — только появилась, 0 — в зоне удара
  progressOf(tg) { return (tg.t - this.time) / this.L.travel; }

  update(dt) {
    if (this.over) return;
    this.time += dt;
    this.levelSum += this.intensity * dt;
    if (this.mode === 'training' && this.time >= this.durationSec) { this.time = this.durationSec; this._end(); return; }
    this.squatting = this.time < this.squatUntil || this._squatHeld;
    this.airborne = this.time < this.airUntil;
    this._spawnUpTo(this.time + this.L.travel + 0.2);

    for (const tg of this.targets) {
      if (tg.result) continue;
      const d = this.time - tg.t;
      // присед и прыжок засчитываются по состоянию тела рядом с битом
      if (tg.kind === 'duck' && this.squatting && d > -WINDOW_GOOD - 0.1 && d < WINDOW_GOOD) this._hit(tg, Math.abs(d) < WINDOW_PERFECT + 0.1);
      else if (tg.kind === 'jump' && this.airborne && d > -WINDOW_GOOD - 0.1 && d < WINDOW_GOOD) this._hit(tg, Math.abs(d) < WINDOW_PERFECT + 0.1);
      else if (d > WINDOW_GOOD) this._miss(tg);
    }
    this.targets = this.targets.filter((tg) => this.time - tg.t < KEEP_AFTER);
  }

  _hit(tg, perfect) {
    tg.result = 'hit'; tg.quality = perfect ? 'perfect' : 'good'; tg.at = this.time;
    this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo);
    this.hits++; if (perfect) this.perfect++;
    this.score += (perfect ? 100 : 60) * this.multiplier;
    this.onEvent(perfect ? 'perfect' : 'good', tg);
  }

  _miss(tg) {
    tg.result = 'miss'; tg.at = this.time;
    this.combo = 0; this.misses++;
    this.onEvent('miss', tg);
    if (this.mode === 'classic' && --this.lives <= 0) this._end();
  }

  _end() { if (!this.over) { this.over = true; this.onEvent('finish'); } }

  // Удар рукой: hand 'L' или 'R'. Засчитывается ближайшей мишени этой руки в окне.
  punch(hand) {
    if (this.over) return;
    this.punches++; this.lastPunch[hand] = this.time;
    const cand = this.targets
      .filter((tg) => !tg.result && tg.kind === hand && Math.abs(tg.t - this.time) <= WINDOW_GOOD)
      .sort((a, b) => Math.abs(a.t - this.time) - Math.abs(b.t - this.time))[0];
    if (cand) this._hit(cand, Math.abs(cand.t - this.time) <= WINDOW_PERFECT);
    else this.onEvent('punch', hand);
  }

  // Присед: hold — держать, пока игрок в приседе (камера); иначе на sec секунд (клавиатура)
  duck(sec = 0.6) { if (!this.squatting) this.ducks++; this.squatUntil = this.time + sec; this.squatting = true; }
  setSquat(on) { if (on && !this._squatHeld && !this.squatting) this.ducks++; this._squatHeld = on; }
  jump(sec = 0.6) { if (this.time >= this.airUntil) this.jumps++; this.airUntil = this.time + sec; this.airborne = true; }

  // Ближайшая мишень для подсказки
  hint() { return this.targets.find((tg) => !tg.result && tg.t >= this.time - WINDOW_GOOD) || null; }

  get phase() {
    return { label: this.levelName, level: this.intensity, nextIn: null };
  }

  stats() {
    const total = this.hits + this.misses;
    return {
      score: this.score, time: this.time, hits: this.hits, perfect: this.perfect, misses: this.misses,
      punches: this.punches, ducks: this.ducks, jumps: this.jumps, maxCombo: this.maxCombo,
      accuracy: total ? Math.round((this.hits / total) * 100) : 0,
      avgLevel: this.time ? this.levelSum / this.time : 0,
    };
  }
}
