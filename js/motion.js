// Превращает точки тела (MediaPipe Pose, координаты 0..1, x уже зеркальный)
// в игровые действия: дорожка, прыжок, присед, руки вверх (пауза).
// Бег на месте не распознаётся: скоростью управляет программа тренировки (program.js).

// Пороги по умолчанию, в длинах корпуса (плечи → таз). После пошаговой калибровки
// они подгоняются под амплитуду движений конкретного человека.
export const DEFAULT_THRESHOLDS = {
  enterL: 0.45, enterR: 0.45, // смещение вбок для смены дорожки
  jumpUp: 0.22, jumpSh: 0.15, // таз и плечи выше стойки
  squat: 0.32, squatSh: 0.22, // таз и плечи ниже стойки
};

// Шаги калибровки: сначала замереть, потом показать каждое движение один раз.
export const CAL_STEPS = ['stand', 'left', 'right', 'jump', 'squat'];
const STEP_TIMEOUT = 7000; // мс; если движение не показали, оставляем порог по умолчанию
const STEP_PAUSE = 450;    // мс паузы между шагами, чтобы человек успел вернуться в стойку

const clamp = (v, a, b) => Math.max(a, Math.min(b, v));

// Рука в сторону: кисть дальше ARM_OUT длин корпуса от середины плеч по горизонтали
// и выше нижней части корпуса. Опущенные руки и взмахи при беге дают ~0,4–0,6.
const ARM_OUT = 0.85;
const ARM_HOLD = 35;     // мс: ~1 кадр камеры, чтобы не ловить единичный выброс точки
const LANE_MERGE = 700;  // мс: шаг и рука в одну сторону подряд считаются одним действием

const I = { nose: 0, lSh: 11, rSh: 12, lWr: 15, rWr: 16, lHip: 23, rHip: 24 };

function ok(p) {
  if (!p) return false;
  if (p.x < -0.02 || p.x > 1.02 || p.y < -0.02 || p.y > 1.02) return false;
  return p.visibility === undefined || p.visibility === 0 || p.visibility > 0.4;
}

// aspect = ширина/высота кадра. Координаты MediaPipe нормированы отдельно по ширине
// и высоте, поэтому x умножаем на aspect: тогда смещение вбок и длина корпуса
// измеряются в одних единицах, и шаг в сторону не «сжимается» в широком кадре.
export function features(lm, aspect = 1) {
  if (!lm) return null;
  const ls = lm[I.lSh], rs = lm[I.rSh], lh = lm[I.lHip], rh = lm[I.rHip];
  if (!ok(ls) || !ok(rs) || !ok(lh) || !ok(rh)) return null;
  const hipX = (lh.x + rh.x) / 2, hipY = (lh.y + rh.y) / 2;
  const shX = (ls.x + rs.x) / 2;
  const shY = (ls.y + rs.y) / 2;
  const torso = hipY - shY;
  if (torso < 0.04) return null;
  const nose = lm[I.nose], lw = lm[I.lWr], rw = lm[I.rWr];
  const handsUp = ok(lw) && ok(rw) && ok(nose) && lw.y < nose.y - 0.15 * torso && rw.y < nose.y - 0.15 * torso;
  // какая рука вытянута в сторону: −1 влево, 1 вправо, 0 нет (или обе сразу)
  let out = 0, both = false;
  for (const w of [lw, rw]) {
    if (!ok(w) || w.y > hipY - 0.35 * torso) continue;
    const ex = ((w.x - shX) * aspect) / torso;
    const side = ex < -ARM_OUT ? -1 : ex > ARM_OUT ? 1 : 0;
    if (side && out && side !== out) both = true;
    if (side) out = side;
  }
  return {
    armSide: handsUp || both ? 0 : out,
    // центр тела по горизонтали: середина между тазом и плечами (устойчивее к покачиванию)
    bodyX: ((hipX + shX) / 2) * aspect,
    hipX, hipY, shY, torso,
    handsUp,
  };
}

export class MotionDetector {
  constructor(sensitivity = 1) {
    this.sens = sensitivity;
    this.aspect = 1; // ширина/высота кадра камеры, задаётся снаружи
    this.reset();
  }
  setSensitivity(s) { this.sens = s; }

  reset() {
    this.base = null; this.calBuf = []; this.stableSince = null; this.calProgress = 0;
    this.th = { ...DEFAULT_THRESHOLDS };
    this.calStep = 'stand'; this.stepStart = null; this.stepPeak = null; this.stepIn = false;
    this.stepDoneAt = null; this.measured = {};
    this.sm = null; this.lane = 0; this.inJump = false; this.inSquat = false;
    this._resetLaneInput();
    this.handsSince = null; this.handsFired = false; this.lastSeen = 0;
  }

  _resetLaneInput() {
    this.lane = 0; this.zone = 0;
    this.arm = 0; this.armSince = null; this.armFired = false;
    this.lastMove = null; // { dir, t, src } — для склейки шага и руки
  }

  // Сдвиг дорожки от шага ('step') или руки ('arm'). Если другой источник уже
  // сдвинул в ту же сторону меньше LANE_MERGE мс назад, это то же самое действие.
  _move(dir, src, t) {
    const lm = this.lastMove;
    if (lm && lm.dir === dir && lm.src !== src && !lm.merged && t - lm.t < LANE_MERGE) { lm.merged = true; return; }
    this.lastMove = { dir, t, src, merged: false };
    this.lane = clamp(this.lane + dir, -1, 1);
  }

  get calibrated() { return this.calStep === 'done'; }

  // Пошаговая калибровка, вызывается на каждый кадр до готовности.
  // 1) stand: человек стоит неподвижно ~1,5 с — запоминаем стойку;
  // 2) left / right / jump / squat: человек один раз показывает движение,
  //    мы меряем его амплитуду и ставим порог примерно на половину от неё.
  // Возвращает общий прогресс 0..1; текущий шаг — в this.calStep.
  calibrate(lm, t) {
    if (this.calStep === 'stand') {
      this._calibrateStand(lm, t);
      if (this.base) { this.calStep = 'left'; this.stepStart = t; this.stepDoneAt = t; }
    } else if (this.calStep !== 'done') {
      this._calibrateMove(lm, t);
    }
    const i = this.calStep === 'done' ? CAL_STEPS.length : CAL_STEPS.indexOf(this.calStep);
    const inStep = this.calStep === 'stand' ? this.calProgress : this.stepIn ? 0.5 : 0;
    return Math.min(1, (i + inStep) / CAL_STEPS.length);
  }

  // Шаг калибровки сейчас ждёт паузу после предыдущего (показать «Отлично!»)
  get calBetween() { return this.stepDoneAt !== null && this.calStep !== 'stand'; }

  _calibrateStand(lm, t) {
    const f = features(lm, this.aspect);
    if (!f) { this.calBuf = []; this.stableSince = null; this.calProgress = 0; return; }
    this.calBuf.push({ t, ...f });
    this.calBuf = this.calBuf.filter((s) => t - s.t < 1000);
    const xs = this.calBuf.map((s) => s.bodyX), ys = this.calBuf.map((s) => s.hipY);
    const spread = Math.max(range(xs), range(ys)) / f.torso;
    if (spread < 0.12 && this.calBuf.length > 5) {
      if (this.stableSince === null) this.stableSince = t;
    } else this.stableSince = null;
    this.calProgress = this.stableSince === null ? 0 : Math.min(1, (t - this.stableSince) / 1500);
    if (this.calProgress >= 1) this._setBase(this.calBuf);
  }

  _calibrateMove(lm, t) {
    if (this.stepDoneAt !== null) {           // короткая пауза между шагами
      if (t - this.stepDoneAt < STEP_PAUSE) return;
      this.stepDoneAt = null; this.stepStart = t; this.stepIn = false; this.stepPeak = null;
    }
    const f = features(lm, this.aspect);
    if (f) {
      const m = this._measure(f);
      const step = this.calStep;
      // «вошёл в движение» по мягкому порогу, затем ловим пик, пока человек не вернётся
      if (step === 'left' || step === 'right') {
        const v = step === 'left' ? -m.dx : m.dx;
        if (!this.stepIn && v > 0.18) { this.stepIn = true; this.stepPeak = { v, since: t }; }
        if (this.stepIn) {
          this.stepPeak.v = Math.max(this.stepPeak.v, v);
          if (v < this.stepPeak.v * 0.5 || t - this.stepPeak.since > 1200) return this._finishStep(t, { v: this.stepPeak.v });
        }
      } else if (step === 'jump') {
        if (!this.stepIn && m.up > 0.1 && m.shUp > 0.06) { this.stepIn = true; this.stepPeak = { up: m.up, sh: m.shUp }; }
        if (this.stepIn) {
          this.stepPeak.up = Math.max(this.stepPeak.up, m.up); this.stepPeak.sh = Math.max(this.stepPeak.sh, m.shUp);
          if (m.up < 0.04) return this._finishStep(t, this.stepPeak);
        }
      } else if (step === 'squat') {
        if (!this.stepIn && m.down > 0.14 && m.shDown > 0.1) { this.stepIn = true; this.stepPeak = { down: m.down, sh: m.shDown, since: t }; }
        if (this.stepIn) {
          this.stepPeak.down = Math.max(this.stepPeak.down, m.down); this.stepPeak.sh = Math.max(this.stepPeak.sh, m.shDown);
          if (m.down < this.stepPeak.down * 0.45 || t - this.stepPeak.since > 1500) return this._finishStep(t, this.stepPeak);
        }
      }
    }
    if (t - this.stepStart > STEP_TIMEOUT) this._finishStep(t, null); // не показали — оставляем порог по умолчанию
  }

  _finishStep(t, peak) {
    const th = this.th, step = this.calStep;
    this.measured[step] = peak;
    if (peak) {
      if (step === 'left') th.enterL = clamp(peak.v * 0.5, 0.22, 0.7);
      if (step === 'right') th.enterR = clamp(peak.v * 0.5, 0.22, 0.7);
      if (step === 'jump') { th.jumpUp = clamp(peak.up * 0.45, 0.15, 0.35); th.jumpSh = clamp(peak.sh * 0.45, 0.1, 0.25); }
      if (step === 'squat') { th.squat = clamp(peak.down * 0.5, 0.2, 0.45); th.squatSh = clamp(peak.sh * 0.5, 0.13, 0.32); }
    }
    const next = CAL_STEPS[CAL_STEPS.indexOf(step) + 1];
    this.calStep = next || 'done';
    this.stepDoneAt = next ? t : null;
    this.stepIn = false; this.stepPeak = null;
    // после калибровки движения начинаем со средней дорожки и без «висящих» прыжка и приседа
    if (!next) { this._resetLaneInput(); this.inJump = false; this.inSquat = false; }
  }

  // Сглаженные смещения от стойки в длинах корпуса
  _measure(f) {
    const a = 0.7, b = this.base; // сглаживание: выше — быстрее отклик
    this.sm.bodyX += (f.bodyX - this.sm.bodyX) * a;
    this.sm.hipY += (f.hipY - this.sm.hipY) * a;
    this.sm.shY += (f.shY - this.sm.shY) * a;
    const T = b.torso;
    const up = (b.hipY - this.sm.hipY) / T, shUp = (b.shY - this.sm.shY) / T;
    return { dx: (this.sm.bodyX - b.bodyX) / T, up, shUp, down: -up, shDown: -shUp };
  }

  // «Начать без ожидания»: стойка по последнему кадру (если её ещё нет),
  // для непоказанных движений остаются пороги по умолчанию.
  forceCalibrate(lm) {
    if (!this.base) {
      const f = features(lm, this.aspect);
      if (f) this._setBase([f]);
    }
    if (this.base) { this.calStep = 'done'; this.stepDoneAt = null; this._resetLaneInput(); this.inJump = false; this.inSquat = false; }
    return !!this.base;
  }

  _setBase(buf) {
    const avg = (k) => {
      const v = buf.map((s) => s[k]).filter((x) => x !== null && x !== undefined);
      return v.length ? v.reduce((a, b) => a + b, 0) / v.length : null;
    };
    this.base = { bodyX: avg('bodyX'), hipY: avg('hipY'), shY: avg('shY'), torso: avg('torso') };
    this.sm = { bodyX: this.base.bodyX, hipY: this.base.hipY, shY: this.base.shY };
    this.lane = 0;
  }

  // Основной вызов на каждый кадр камеры. t в мс.
  update(lm, t) {
    const out = { present: false, lane: this.lane, jump: false, squat: this.inSquat, pauseToggle: false };
    const f = features(lm, this.aspect);
    if (!f || !this.base) return out;
    out.present = true; this.lastSeen = t;
    const b = this.base, s = this.sens;

    const m = this._measure(f), th = this.th;

    // --- дорожка: шаг в сторону и/или рука в сторону ---
    // Шаг: зона тела (слева / центр / справа) с гистерезисом; переход между зонами — сдвиг.
    const dx = m.dx;
    const inL = th.enterL / s, inR = th.enterR / s, outL = inL * 0.55, outR = inR * 0.55;
    let zone = this.zone;
    if (zone === 0) { if (dx < -inL) zone = -1; else if (dx > inR) zone = 1; }
    else if (zone === -1) { if (dx > inR) zone = 1; else if (dx > -outL) zone = 0; }
    else if (zone === 1) { if (dx < -inL) zone = -1; else if (dx < outR) zone = 0; }
    for (let k = this.zone; k !== zone; k += Math.sign(zone - k)) this._move(Math.sign(zone - k), 'step', t);
    this.zone = zone;
    // Рука: вытянул в сторону и подержал ~0,1 с — сдвиг на одну дорожку; снова — после того как опустил
    if (f.armSide !== this.arm) { this.arm = f.armSide; this.armSince = t; this.armFired = false; }
    if (this.arm && !this.armFired && t - this.armSince >= ARM_HOLD) { this.armFired = true; this._move(this.arm, 'arm', t); }
    out.lane = this.lane;
    out.arm = this.arm;

    // --- прыжок и присед (вертикаль таза и плеч относительно стойки) ---
    const { up, shUp, down, shDown } = m;
    if (!this.inJump && !this.inSquat && up > th.jumpUp / s && shUp > th.jumpSh / s) {
      this.inJump = true; out.jump = true;
    } else if (this.inJump && up < (th.jumpUp * 0.35) / s) this.inJump = false;

    if (!this.inSquat && !this.inJump && down > th.squat / s && shDown > th.squatSh / s) {
      this.inSquat = true;
    } else if (this.inSquat && down < (th.squat * 0.55) / s) this.inSquat = false;
    out.squat = this.inSquat;

    // --- медленная подстройка стойки (человек чуть сместился вперёд/назад) ---
    if (!this.inJump && !this.inSquat && Math.abs(up) < 0.1) {
      b.hipY += (this.sm.hipY - b.hipY) * 0.004;
      b.shY += (this.sm.shY - b.shY) * 0.004;
      b.torso += (f.torso - b.torso) * 0.004;
    }

    // --- руки вверх на 1 с = пауза ---
    if (f.handsUp) {
      if (this.handsSince === null) this.handsSince = t;
      if (!this.handsFired && t - this.handsSince > 1000) { this.handsFired = true; out.pauseToggle = true; }
    } else { this.handsSince = null; this.handsFired = false; }

    return out;
  }
}

// Для подсказки на превью камеры: где центр и границы дорожек (в долях ширины кадра)
MotionDetector.prototype.laneGuide = function () {
  if (!this.base || !this.sm) return null;
  const k = this.base.torso / this.aspect;
  return {
    center: this.base.bodyX / this.aspect,
    left: (this.th.enterL / this.sens) * k,
    right: (this.th.enterR / this.sens) * k,
    pos: this.sm.bodyX / this.aspect,
    lane: this.lane,
  };
};

function range(a) { return Math.max(...a) - Math.min(...a); }
