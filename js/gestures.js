// Распознавание движений для игр на месте: удары руками (BoxBeat), прыжок,
// присед и поза всего тела (PoseFlow). Вход — точки MediaPipe Pose
// (x уже зеркальный, 0..1), выход — игровые события и описание позы.
//
// Калибровка простая: человек стоит спокойно ~1 с, мы запоминаем стойку
// (высоту таза и плеч, длину корпуса). Все пороги считаются в длинах корпуса.

import { features } from './motion.js';

const P = {
  nose: 0, lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16,
  lHip: 23, rHip: 24, lKnee: 25, rKnee: 26, lAnk: 27, rAnk: 28,
};

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const range = (a) => (a.length ? Math.max(...a) - Math.min(...a) : 0);

function vis(p) {
  if (!p) return false;
  if (p.x < -0.05 || p.x > 1.05 || p.y < -0.05 || p.y > 1.05) return false;
  return p.visibility === undefined || p.visibility === 0 || p.visibility > 0.45;
}

// Угол отрезка a→b на экране в градусах: 0 — вправо, 90 — вверх, 180 — влево, 270 — вниз.
// x умножаем на aspect, чтобы углы не искажались в широком кадре.
export function segAngle(a, b, aspect = 1) {
  const deg = (Math.atan2(-(b.y - a.y), (b.x - a.x) * aspect) * 180) / Math.PI;
  return (deg + 360) % 360;
}

// Разница углов в градусах, 0..180
export function angleDiff(a, b) {
  const d = Math.abs(((a - b) % 360 + 360) % 360);
  return d > 180 ? 360 - d : d;
}

// Сегменты тела для сравнения поз. «Левый» — левая сторона экрана
// (картинка зеркальная, поэтому это и левая рука самого игрока).
export const SEGMENTS = {
  lUpper: [P.lSh, P.lEl], lFore: [P.lEl, P.lWr],
  rUpper: [P.rSh, P.rEl], rFore: [P.rEl, P.rWr],
  lThigh: [P.lHip, P.lKnee], lShin: [P.lKnee, P.lAnk],
  rThigh: [P.rHip, P.rKnee], rShin: [P.rKnee, P.rAnk],
};

// Описание позы: углы видимых сегментов, наклон корпуса и положение таза
// относительно стойки (base). Возвращает null, если не видно корпуса.
export function describePose(lm, aspect = 1, base = null) {
  const f = features(lm, aspect);
  if (!f) return null;
  const angles = {};
  for (const [name, [a, b]] of Object.entries(SEGMENTS)) {
    if (vis(lm[a]) && vis(lm[b])) angles[name] = segAngle(lm[a], lm[b], aspect);
  }
  const hip = { x: (lm[P.lHip].x + lm[P.rHip].x) / 2, y: f.hipY };
  const sh = { x: (lm[P.lSh].x + lm[P.rSh].x) / 2, y: f.shY };
  angles.torso = segAngle(hip, sh, aspect);
  const T = base?.torso || f.torso;
  const knee = (k) => (vis(lm[k]) ? (lm[k].y - f.hipY) / T : null);
  return {
    angles,
    hipDrop: base ? (f.hipY - base.hipY) / T : 0,  // >0 — таз ниже стойки
    kneeL: knee(P.lKnee), kneeR: knee(P.rKnee),    // насколько колено ниже таза
    legsVisible: 'lShin' in angles && 'rShin' in angles,
  };
}

// Совпадение позы с целью: 0..1. target.angles — нужные углы сегментов,
// target.hipDrop / kneeUp — дополнительные условия. tol — допуск в градусах
// (до tol всё засчитано, к 2.4·tol оценка падает до нуля).
export function matchPose(desc, target, tol = 24) {
  if (!desc) return 0;
  const scores = [];
  for (const [seg, want] of Object.entries(target.angles || {})) {
    const got = desc.angles[seg];
    if (got === undefined) { scores.push(0.5); continue; } // не видно: не наказываем полностью
    const d = angleDiff(got, want);
    scores.push(clamp(1 - (d - tol) / (tol * 1.4), 0, 1));
  }
  // присед важнее отдельных углов: считаем его за два сегмента
  if (target.hipDrop !== undefined) {
    const v = clamp((desc.hipDrop - target.hipDrop * 0.4) / (target.hipDrop * 0.6), 0, 1);
    scores.push(v, v);
  }
  for (const side of ['L', 'R']) {
    const want = target['knee' + side]; // колено поднято: ниже таза не больше want
    if (want === undefined) continue;
    const got = desc['knee' + side];
    scores.push(got === null ? 0.3 : clamp(1 - (got - want) / 0.35, 0, 1));
  }
  // стоять прямо (без приседа), например на одной ноге
  if (target.maxDrop !== undefined) scores.push(clamp(1 - (desc.hipDrop - target.maxDrop) / 0.15, 0, 1));
  if (!scores.length) return 0;
  // среднее, но один сильно неверный сегмент тянет оценку вниз
  const mean = scores.reduce((a, b) => a + b, 0) / scores.length;
  return mean * (0.5 + 0.5 * Math.min(...scores));
}

// Пороги по умолчанию, в длинах корпуса
export const ARENA_THRESHOLDS = {
  punchFwd: 0.55,   // кисть ближе к камере, чем плечо (по глубине z)
  punchSide: 1.0,   // кисть далеко от плеча на картинке (боковой удар)
  rearm: 0.6,       // доля порога, ниже которой рука считается вернувшейся в защиту
  cooldown: 220,    // мс между ударами одной рукой
  jumpUp: 0.2, squat: 0.28,
};

export class ArenaDetector {
  constructor(sensitivity = 1, { needLegs = false } = {}) {
    this.sens = sensitivity;
    this.needLegs = needLegs; // PoseFlow: нужно видеть человека целиком
    this.aspect = 1;
    this.th = { ...ARENA_THRESHOLDS };
    this.reset();
  }
  setSensitivity(s) { this.sens = s; }

  reset() {
    this.base = null; this.calBuf = []; this.stableSince = null; this.calProgress = 0;
    this.calStep = 'stand';
    this.hand = { l: { armed: true, last: -1e9, ext: 0 }, r: { armed: true, last: -1e9, ext: 0 } };
    this.inJump = false; this.inSquat = false; this.sm = null; this.pose = null;
  }

  get calibrated() { return this.calStep === 'done'; }
  get calBetween() { return false; }
  laneGuide() { return null; }

  // Стойка: человек стоит спокойно ~1 с. Возвращает прогресс 0..1.
  calibrate(lm, t) {
    const f = features(lm, this.aspect);
    const legsOk = !this.needLegs || (lm && vis(lm[P.lAnk]) && vis(lm[P.rAnk]));
    this.legsMissing = !!f && !legsOk; // для подсказки «отойди дальше»
    if (!f || !legsOk) { this.calBuf = []; this.stableSince = null; this.calProgress = 0; this.calStep = 'stand'; return 0; }
    this.calBuf.push({ t, ...f });
    this.calBuf = this.calBuf.filter((s) => t - s.t < 800);
    const spread = Math.max(range(this.calBuf.map((s) => s.bodyX)), range(this.calBuf.map((s) => s.hipY))) / f.torso;
    if (spread < 0.15 && this.calBuf.length > 4) { if (this.stableSince === null) this.stableSince = t; } else this.stableSince = null;
    this.calProgress = this.stableSince === null ? 0 : Math.min(1, (t - this.stableSince) / 1000);
    if (this.calProgress >= 1) this._setBase(this.calBuf);
    return this.calProgress;
  }

  forceCalibrate(lm) {
    if (!this.base) { const f = features(lm, this.aspect); if (f) this._setBase([f]); }
    return !!this.base;
  }

  _setBase(buf) {
    const avg = (k) => buf.reduce((a, s) => a + s[k], 0) / buf.length;
    this.base = { hipY: avg('hipY'), shY: avg('shY'), torso: avg('torso'), bodyX: avg('bodyX') };
    this.sm = { hipY: this.base.hipY, shY: this.base.shY };
    this.calStep = 'done';
  }

  // Насколько вытянута рука: max(вперёд к камере, в сторону на картинке),
  // в долях порога (1 = удар).
  _extension(lm, sh, el, wr, T) {
    if (!vis(lm[sh]) || !vis(lm[wr])) return 0;
    const s = lm[sh], w = lm[wr];
    // опущенная рука (кисть у таза или ниже) — не удар
    if (w.y > (lm[P.lHip].y + lm[P.rHip].y) / 2 - 0.3 * T) return 0;
    const fwd = ((s.z ?? 0) - (w.z ?? 0)) * this.aspect / T;
    const side = Math.hypot((w.x - s.x) * this.aspect, w.y - s.y) / T;
    return Math.max(fwd / (this.th.punchFwd / this.sens), side / (this.th.punchSide / this.sens));
  }

  // Основной вызов на каждый кадр камеры. t в мс.
  update(lm, t) {
    const out = { present: false, punchL: false, punchR: false, jump: false, squat: this.inSquat, pose: null };
    const f = features(lm, this.aspect);
    if (!f || !this.base) return out;
    out.present = true;
    const b = this.base, s = this.sens, th = this.th;

    // удары: рука вытянулась за порог после того, как была в защите
    for (const [key, sh, el, wr, name] of [['l', P.lSh, P.lEl, P.lWr, 'punchL'], ['r', P.rSh, P.rEl, P.rWr, 'punchR']]) {
      const h = this.hand[key];
      const ext = this._extension(lm, sh, el, wr, b.torso);
      h.ext = ext;
      if (h.armed && ext >= 1 && t - h.last > th.cooldown) { out[name] = true; h.armed = false; h.last = t; }
      else if (!h.armed && ext < th.rearm) h.armed = true;
    }

    // прыжок и присед по высоте таза и плеч
    const a = 0.7;
    this.sm.hipY += (f.hipY - this.sm.hipY) * a;
    this.sm.shY += (f.shY - this.sm.shY) * a;
    const up = (b.hipY - this.sm.hipY) / b.torso, shUp = (b.shY - this.sm.shY) / b.torso;
    if (!this.inJump && !this.inSquat && up > th.jumpUp / s && shUp > (th.jumpUp * 0.7) / s) { this.inJump = true; out.jump = true; }
    else if (this.inJump && up < (th.jumpUp * 0.35) / s) this.inJump = false;
    if (!this.inSquat && !this.inJump && -up > th.squat / s && -shUp > (th.squat * 0.7) / s) this.inSquat = true;
    else if (this.inSquat && -up < (th.squat * 0.5) / s) this.inSquat = false;
    out.squat = this.inSquat;
    out.jumping = this.inJump;

    this.pose = describePose(lm, this.aspect, b);
    out.pose = this.pose;
    return out;
  }
}
