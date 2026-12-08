// Игровая логика одного игрока. Ничего не знает ни о графике, ни о том,
// откуда приходит управление (камера, клавиатура, в будущем проектор).

import { programAt } from './program.js';

export const LANES = [-2.2, 0, 2.2];

// Типы препятствий: low перепрыгнуть, high пригнуться, block обойти
export const KINDS = {
  low: ['pipe', 'cones', 'barrier', 'manhole'],
  high: ['arch', 'gate'],
  block: ['bus'],
};

export function mulberry32(a) {
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const GRAVITY = 22;
const JUMP_V = 8;
const HIT_PENALTY = 10;

export class RunnerGame {
  constructor({ mode = 'training', durationSec = 300, seed = 1, onEvent } = {}) {
    this.mode = mode;
    this.duration = durationSec;
    this.rng = mulberry32(seed);
    this.onEvent = onEvent || (() => {});
    this.dist = 0; this.time = 0;
    this.lane = 1; this.x = 0; this.y = 0; this.vy = 0;
    this.duckT = 0; this.invulnT = 0; this.slowT = 0;
    this.coins = 0; this.hits = 0; this.jumps = 0; this.ducks = 0; this.laneChanges = 0;
    this.obstacles = []; this.coinItems = [];
    this.over = false; this.idSeq = 1;
    this.speed = 0; this.levelTime = 0;
    this.phase = programAt(0, { mode, duration: durationSec });
    this.nextRow = Math.max(35, this.phase.speed * 3.5); // первые ~3,5 с без препятствий
    this._wasDucking = false;
  }

  get score() { return Math.floor(this.dist) + this.coins * 10; }
  get onGround() { return this.y <= 0.001; }
  get ducking() { return this.duckT > 0 && this.onGround; }

  // ---- управление ----
  setLane(i) {
    i = Math.max(0, Math.min(2, i));
    if (i !== this.lane) { this.lane = i; this.laneChanges++; this.onEvent('lane'); }
  }
  moveLane(d) { this.setLane(this.lane + d); }
  jump() {
    if (!this.onGround || this.over) return;
    this.vy = JUMP_V; this.duckT = 0; this.jumps++; this.onEvent('jump');
  }
  duck(sec = 0.7) {
    if (this.over) return;
    if (!this.onGround) this.vy = Math.min(this.vy, -12); // быстрое приземление
    this.duckT = Math.max(this.duckT, sec);
  }

  // ---- генерация трассы ----
  _spawnRow(z) {
    const r = this.rng;
    const early = this.time < 20;
    const lanes = [0, 1, 2];
    const row = [];
    const p = r();
    if (!early && p < 0.3) {
      // через всю дорогу: обязательно прыгнуть или присесть
      const type = r() < 0.55 ? 'low' : 'high';
      const kind = pick(r, KINDS[type]);
      for (const l of lanes) row.push({ lane: l, type, kind });
    } else if (p < 0.6) {
      // 1–2 преграды вида low/high, остальное свободно
      const n = early ? 1 : 1 + (r() < 0.5 ? 1 : 0);
      for (const l of shuffle(r, lanes).slice(0, n)) {
        const type = r() < 0.6 ? 'low' : 'high';
        row.push({ lane: l, type, kind: pick(r, KINDS[type]) });
      }
    } else {
      // глухие блоки, нужно сменить дорожку
      const n = early ? 1 : 1 + (r() < 0.45 ? 1 : 0);
      for (const l of shuffle(r, lanes).slice(0, n)) row.push({ lane: l, type: 'block', kind: 'bus' });
    }
    for (const o of row) {
      const depth = o.type === 'block' ? 5 : o.kind === 'arch' || o.kind === 'gate' ? 0.6 : 0.8;
      this.obstacles.push({ id: this.idSeq++, z, depth, ...o, hit: false, passed: false });
    }
    // монетки
    const blocked = new Set(row.filter((o) => o.type === 'block').map((o) => o.lane));
    const free = lanes.filter((l) => !blocked.has(l));
    const coinLane = pick(r, free.length ? free : lanes);
    const lowHere = row.find((o) => o.lane === coinLane && o.type === 'low');
    for (let k = -3; k <= 3; k++) {
      const cz = z + k * 2.2;
      let cy = 1.0;
      if (lowHere) cy = 1.0 + 1.3 * Math.max(0, 1 - (k * k) / 10);
      if (row.find((o) => o.lane === coinLane && o.type === 'high') && Math.abs(k) <= 1) cy = 0.6;
      this.coinItems.push({ id: this.idSeq++, z: cz, lane: coinLane, y: cy, taken: false });
    }
  }

  // Расстояние между рядами препятствий: примерно 2,2 с бега на текущей скорости,
  // к концу тренировки ряды идут чуть чаще (до 1,6 с).
  _rowGap() {
    const progress = this.mode === 'training' ? Math.min(1, this.time / this.duration) : Math.min(1, this.time / 600);
    return Math.max(14, this.speed * (2.2 - 0.6 * progress));
  }

  // Подсказка для игрока: что сделать перед ближайшим препятствием на своей дорожке.
  // Возвращает { action: 'jump' | 'duck' | 'left' | 'right', timeTo, id } или null.
  // Смотрим не дальше horizon секунд вперёд, чтобы стрелка не висела постоянно.
  hint(horizon = 1.8) {
    if (this.over) return null;
    const v = Math.max(1, this.speed);
    let best = null;
    for (const o of this.obstacles) {
      if (o.hit || o.passed || o.lane !== this.lane) continue;
      const timeTo = (o.z - o.depth / 2 - this.dist) / v;
      if (timeTo < -0.1 || timeTo > horizon) continue;
      if (!best || timeTo < best.timeTo) best = { o, timeTo };
    }
    if (!best) return null;
    const { o, timeTo } = best;
    let action;
    if (o.type === 'low') action = 'jump';
    else if (o.type === 'high') action = 'duck';
    else {
      // глухой блок: ищем ближайшую дорожку, где нет блока ни в этом ряду,
      // ни по пути к нему (иначе можно врезаться в соседний автобус при перестроении)
      const blockedIn = (zFrom, zTo) => new Set(this.obstacles
        .filter((x) => x.type === 'block' && !x.passed && x.z + x.depth / 2 >= zFrom && x.z - x.depth / 2 <= zTo)
        .map((x) => x.lane));
      let blocked = blockedIn(this.dist - 1, o.z);
      if (blocked.size >= 3) blocked = blockedIn(o.z - 0.1, o.z + 0.1);
      const free = [0, 1, 2].filter((l) => !blocked.has(l))
        .sort((a, b) => Math.abs(a - this.lane) - Math.abs(b - this.lane) || Math.abs(a - 1) - Math.abs(b - 1));
      if (!free.length) return null;
      // соседняя дорожка в сторону цели прямо сейчас занята автобусом сбоку —
      // подождём, стрелка появится, когда перестроиться будет безопасно
      const next = this.lane + Math.sign(free[0] - this.lane);
      if (blockedIn(this.dist - 1, this.dist + 1).has(next)) return null;
      action = free[0] < this.lane ? 'left' : 'right';
    }
    return { action, timeTo, id: o.id };
  }

  laneOfX(x) {
    let best = 0;
    for (let i = 1; i < 3; i++) if (Math.abs(x - LANES[i]) < Math.abs(x - LANES[best])) best = i;
    return best;
  }

  update(dt) {
    if (this.over) return;
    dt = Math.min(dt, 0.05);
    this.time += dt;

    // скорость задаёт программа тренировки
    this.phase = programAt(this.time, { mode: this.mode, duration: this.duration });
    this.levelTime += this.phase.level * dt;
    this.speed = this.phase.speed * (this.slowT > 0 ? 0.6 : 1);

    // спавн: ряды появляются заранее, не ближе 130 м и не меньше ~5 с бега впереди
    while (this.nextRow < this.dist + Math.max(130, this.speed * 5)) {
      this._spawnRow(this.nextRow);
      this.nextRow += this._rowGap();
    }

    // На большой скорости за кадр пробегаем несколько метров: двигаемся мелкими
    // шагами (≤ 0,5 м), чтобы не «проскочить» препятствие или монету.
    const sub = Math.max(1, Math.ceil((this.speed * dt) / 0.5));
    for (let i = 0; i < sub && !this.over; i++) this._advance(dt / sub);

    // уборка
    const behind = this.dist - 20;
    this.obstacles = this.obstacles.filter((o) => o.z > behind);
    this.coinItems = this.coinItems.filter((c) => c.z > behind && !c.taken);

    if (this.mode === 'training' && this.time >= this.duration) {
      this.over = true; this.onEvent('finish');
    }
  }

  // Один маленький шаг физики: движение, таймеры, столкновения, монеты
  _advance(dt) {
    this.dist += this.speed * dt;

    const tx = LANES[this.lane];
    this.x += (tx - this.x) * Math.min(1, dt * 18); // быстрый, но плавный перебег на соседнюю дорожку
    if (!this.onGround || this.vy > 0) {
      this.vy -= GRAVITY * dt;
      this.y = Math.max(0, this.y + this.vy * dt);
      if (this.y === 0 && this.vy < 0) this.vy = 0;
    }
    const wasDuck = this._wasDucking;
    this.duckT = Math.max(0, this.duckT - dt);
    this.invulnT = Math.max(0, this.invulnT - dt);
    this.slowT = Math.max(0, this.slowT - dt);
    if (this.ducking && !wasDuck) { this.ducks++; this.onEvent('duck'); }
    this._wasDucking = this.ducking;

    const myLane = this.laneOfX(this.x);
    for (const o of this.obstacles) {
      if (o.hit || o.passed) continue;
      if (o.z + o.depth / 2 < this.dist - 0.4) { o.passed = true; continue; }
      if (Math.abs(o.z - this.dist) > o.depth / 2 + 0.4) continue;
      if (o.lane !== myLane) continue;
      let ok = false;
      if (o.type === 'low') ok = this.y > 0.55;
      else if (o.type === 'high') ok = this.duckT > 0 && this.y < 0.35;
      if (!ok && this.invulnT <= 0) this._hit(o);
      if (this.over) return;
    }
    for (const c of this.coinItems) {
      if (c.taken) continue;
      if (Math.abs(c.z - this.dist) < 0.9 && c.lane === myLane && Math.abs(c.y - (this.y + 0.9)) < 1.1) {
        c.taken = true; this.coins++; this.onEvent('coin');
      }
    }
  }

  _hit(o) {
    o.hit = true;
    this.hits++;
    if (this.mode === 'classic') {
      this.over = true; this.onEvent('crash');
    } else {
      this.coins = Math.max(0, this.coins - HIT_PENALTY);
      this.invulnT = 1.5; this.slowT = 1.0;
      this.onEvent('hit');
    }
  }

  stats() {
    return {
      score: this.score, coins: this.coins, dist: Math.floor(this.dist), time: this.time,
      jumps: this.jumps, ducks: this.ducks, laneChanges: this.laneChanges, hits: this.hits,
      avgLevel: this.time > 0 ? this.levelTime / this.time : 0,
    };
  }
}

function pick(r, arr) { return arr[Math.floor(r() * arr.length)]; }
function shuffle(r, arr) {
  const a = arr.slice();
  for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
  return a;
}
