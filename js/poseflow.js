// PoseFlow: на игрока едут стены с вырезом-силуэтом. Нужно успеть принять
// такую же позу, чтобы пройти сквозь вырез. Чистая логика без графики.
//
// Позы задаются углами сегментов тела на экране (см. gestures.js):
// 0° — вправо, 90° — вверх, 180° — влево, 270° — вниз. «Левая» сторона —
// левая сторона экрана; картинка зеркальная, так что это и левая рука игрока.

import { mulberry32 } from './game.js';
import { matchPose } from './gestures.js';

// match — что проверяем, draw — как рисуем силуэт (недостающие углы берутся из стойки)
export const POSES = {
  star: {
    match: { angles: { lUpper: 140, lFore: 140, rUpper: 40, rFore: 40, lThigh: 250, lShin: 250, rThigh: 290, rShin: 290 } },
    draw: { lUpper: 140, lFore: 140, rUpper: 40, rFore: 40, lThigh: 248, lShin: 248, rThigh: 292, rShin: 292 },
  },
  lunge: { // боковой выпад влево: левое колено согнуто, правая нога прямая в сторону
    match: { angles: { lThigh: 220, lShin: 270, rThigh: 306, rShin: 306 }, hipDrop: 0.18 },
    draw: { lUpper: 200, lFore: 200, rUpper: 340, rFore: 340, lThigh: 218, lShin: 270, rThigh: 306, rShin: 306 },
    drop: 0.28,
  },
  squat: {
    match: { hipDrop: 0.38 },
    draw: { lUpper: 250, lFore: 285, rUpper: 290, rFore: 255, lThigh: 210, lShin: 280, rThigh: 330, rShin: 260 },
    drop: 0.55,
  },
  armsUp: {
    match: { angles: { lUpper: 95, lFore: 92, rUpper: 85, rFore: 88 } },
    draw: { lUpper: 96, lFore: 92, rUpper: 84, rFore: 88 },
  },
  leanL: { // наклон влево, правая рука над головой
    match: { angles: { torso: 112, rUpper: 115, rFore: 150, lUpper: 262 } },
    draw: { torso: 112, rUpper: 115, rFore: 155, lUpper: 255, lFore: 260 },
  },
  leanR: {
    match: { angles: { torso: 68, lUpper: 65, lFore: 30, rUpper: 278 } },
    draw: { torso: 68, lUpper: 65, lFore: 25, rUpper: 285, rFore: 280 },
  },
  tpose: {
    match: { angles: { lUpper: 180, lFore: 180, rUpper: 0, rFore: 0 } },
    draw: { lUpper: 180, lFore: 180, rUpper: 0, rFore: 0 },
  },
  strong: { // «сила»: плечи в стороны, предплечья вверх
    match: { angles: { lUpper: 180, lFore: 90, rUpper: 0, rFore: 90 } },
    draw: { lUpper: 180, lFore: 90, rUpper: 0, rFore: 90 },
  },
  kneeL: { // «цапля»: левое колено вверх, руки в стороны
    match: { angles: { lUpper: 180, rUpper: 0 }, kneeL: 0.2, maxDrop: 0.12 },
    draw: { lUpper: 175, lFore: 175, rUpper: 5, rFore: 5, lThigh: 345, lShin: 265 },
  },
};

// Позы, которые показываются в примерах на странице игры
export const SAMPLE_POSES = ['star', 'lunge', 'squat', 'armsUp', 'leanL'];

// Стойка: руки вдоль тела, ноги прямо
const REST = { torso: 90, lUpper: 262, lFore: 266, rUpper: 278, rFore: 274, lThigh: 266, lShin: 268, rThigh: 274, rShin: 272 };
// Длины сегментов в длинах корпуса
const LEN = { upper: 0.52, fore: 0.48, thigh: 0.78, shin: 0.74, sh: 0.36, hip: 0.17, neck: 0.12, head: 0.22 };

// Точки силуэта для рисования (единицы — длина корпуса, y вверх, ступни на y≈0)
export function poseSkeleton(id) {
  const p = POSES[id] || {};
  const a = { ...REST, ...(p.draw || {}) };
  const dir = (deg, len) => [Math.cos((deg * Math.PI) / 180) * len, Math.sin((deg * Math.PI) / 180) * len];
  const add = (pt, d) => [pt[0] + d[0], pt[1] + d[1]];
  const hip = [0, 0];
  const torsoV = dir(a.torso, 1);
  const neckBase = add(hip, torsoV);
  // плечи и таз перпендикулярно корпусу
  const perp = [Math.cos(((a.torso - 90) * Math.PI) / 180), Math.sin(((a.torso - 90) * Math.PI) / 180)];
  const lSh = [neckBase[0] - perp[0] * LEN.sh, neckBase[1] - perp[1] * LEN.sh];
  const rSh = [neckBase[0] + perp[0] * LEN.sh, neckBase[1] + perp[1] * LEN.sh];
  const lHip = [-LEN.hip, 0], rHip = [LEN.hip, 0];
  const lEl = add(lSh, dir(a.lUpper, LEN.upper)), lWr = add(lEl, dir(a.lFore, LEN.fore));
  const rEl = add(rSh, dir(a.rUpper, LEN.upper)), rWr = add(rEl, dir(a.rFore, LEN.fore));
  const lKn = add(lHip, dir(a.lThigh, LEN.thigh)), lAn = add(lKn, dir(a.lShin, LEN.shin));
  const rKn = add(rHip, dir(a.rThigh, LEN.thigh)), rAn = add(rKn, dir(a.rShin, LEN.shin));
  const head = add(neckBase, dir(a.torso, LEN.neck + LEN.head));
  const pts = { hip, neckBase, lSh, rSh, lHip, rHip, lEl, lWr, rEl, rWr, lKn, lAn, rKn, rAn, head };
  // ставим на пол: самая низкая стопа на y = 0
  const floor = Math.min(lAn[1], rAn[1]);
  for (const k of Object.keys(pts)) pts[k] = [pts[k][0], pts[k][1] - floor];
  return { pts, bones: [
    ['lSh', 'lEl'], ['lEl', 'lWr'], ['rSh', 'rEl'], ['rEl', 'rWr'],
    ['lHip', 'lKn'], ['lKn', 'lAn'], ['rHip', 'rKn'], ['rKn', 'rAn'],
    ['lSh', 'rSh'], ['lHip', 'rHip'], ['lSh', 'lHip'], ['rSh', 'rHip'], ['neckBase', 'head'],
  ], headR: LEN.head, angles: a };
}

export const POSE_LEVELS = {
  // travel чуть больше every: следующая стена уже видна, пока проходишь текущую
  easy: { every: 5.2, travel: 5.6, pass: 0.6, tol: 30 },
  medium: { every: 4.2, travel: 4.6, pass: 0.66, tol: 26 },
  hard: { every: 3.2, travel: 3.6, pass: 0.72, tol: 22 },
};
const PERFECT = 0.86;      // точность для «Идеально»
const JUDGE_BEFORE = 0.6;  // с до стены, с которых считается лучшая попытка
const JUDGE_AFTER = 0.08;
const FIRST_WALL = 3;      // с до первой стены

export class PoseGame {
  constructor({ mode = 'training', durationSec = 180, level = 'medium', seed = 1, lives = 3, sens = 1, onEvent = () => {} } = {}) {
    this.mode = mode; this.durationSec = durationSec; this.onEvent = onEvent;
    this.levelName = POSE_LEVELS[level] ? level : 'medium';
    this.L = POSE_LEVELS[this.levelName];
    this.sens = sens;
    this.rng = mulberry32(seed);
    this.time = 0; this.over = false;
    this.walls = []; this.nextId = 1; this.nextAt = FIRST_WALL + this.L.travel * 0.4;
    this.score = 0; this.combo = 0; this.maxCombo = 0;
    this.passed = 0; this.perfect = 0; this.misses = 0; this.accSum = 0;
    this.lives = lives; this.maxLives = lives;
    this.desc = null; this.keyPose = null; this.keyUntil = -1;
    this.match = 0; // насколько текущая поза похожа на ближайшую стену
    this.levelSum = 0;
    this.lastPose = null;
  }

  get multiplier() { return 1 + Math.min(7, Math.floor(this.combo / 3)); }
  get intensity() { return Math.min(1, 0.65 + this.time / 150); }

  _spawn() {
    const ids = Object.keys(POSES).filter((k) => k !== this.lastPose);
    while (this.nextAt < this.time + this.L.travel + 0.1) {
      const pose = ids[Math.floor(this.rng() * ids.length)];
      this.lastPose = pose;
      this.walls.push({ id: this.nextId++, pose, t: this.nextAt, best: 0, result: null });
      this.nextAt += this.L.every * (this.time < 20 ? 1.15 : 1);
    }
  }

  // Поза с камеры (describePose) — каждый кадр
  setPose(desc) { this.desc = desc; }
  // Поза с клавиатуры: игрок «принимает» позу id на sec секунд
  keyPoseOn(id, sec = 0.9) { this.keyPose = id; this.keyUntil = this.time + sec; }

  _score(wall) {
    if (this.time < this.keyUntil) return this.keyPose === wall.pose ? 1 : 0.1;
    if (!this.desc) return 0;
    return matchPose(this.desc, POSES[wall.pose].match, this.L.tol * this.sens);
  }

  // Ближайшая стена, которую ещё не прошли
  nextWall() { return this.walls.find((w) => !w.result) || null; }
  progressOf(w) { return (w.t - this.time) / this.L.travel; }

  update(dt) {
    if (this.over) return;
    this.time += dt;
    this.levelSum += this.intensity * dt;
    if (this.mode === 'training' && this.time >= this.durationSec) { this.time = this.durationSec; this._end(); return; }
    this._spawn();
    const w = this.nextWall();
    this.match = w ? this._score(w) : 0;
    for (const wall of this.walls) {
      if (wall.result) continue;
      const d = this.time - wall.t;
      if (d > -JUDGE_BEFORE) wall.best = Math.max(wall.best, wall === w ? this.match : this._score(wall));
      if (d >= JUDGE_AFTER) this._judge(wall);
    }
    this.walls = this.walls.filter((x) => this.time - x.t < 1.5);
  }

  _judge(wall) {
    wall.at = this.time;
    this.accSum += wall.best;
    if (wall.best >= this.L.pass) {
      const perfect = wall.best >= PERFECT;
      wall.result = perfect ? 'perfect' : 'good';
      this.passed++; if (perfect) this.perfect++;
      this.combo++; this.maxCombo = Math.max(this.maxCombo, this.combo);
      this.score += Math.round((perfect ? 150 : 100) * wall.best) * this.multiplier;
      this.onEvent(perfect ? 'perfect' : 'good', wall);
    } else {
      wall.result = 'miss';
      this.misses++; this.combo = 0;
      this.onEvent('miss', wall);
      if (this.mode === 'classic' && --this.lives <= 0) this._end();
    }
  }

  _end() { if (!this.over) { this.over = true; this.onEvent('finish'); } }

  hint() { return this.nextWall(); }
  get phase() { return { label: this.levelName, level: this.intensity, nextIn: null }; }

  stats() {
    const n = this.passed + this.misses;
    return {
      score: this.score, time: this.time, walls: this.passed, perfect: this.perfect, misses: this.misses,
      maxCombo: this.maxCombo, accuracy: n ? Math.round((this.accSum / n) * 100) : 0,
      avgLevel: this.time ? this.levelSum / this.time : 0,
    };
  }
}
