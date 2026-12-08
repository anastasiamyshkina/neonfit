import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MotionDetector, DEFAULT_THRESHOLDS } from '../js/motion.js';

const FRAME = 33; // мс, ~30 кадров/с как у камеры

// Упрощённое «тело» в координатах кадра 0..1 (x уже зеркальный).
// lift: подъём левой (>0) или правой (<0) ноги, arm: взмах рук, jitter: шум точек.
// armOut: −1 левая рука вытянута влево, 1 правая вправо, 2 обе в стороны.
function body({ dx = 0, dy = 0, lift = 0, arm = 0, hands = false, jitter = 0, armOut = 0 } = {}) {
  const n = () => (Math.random() - 0.5) * 2 * jitter;
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 0.9 }));
  const p = (x, y) => ({ x: x + dx + n(), y: y + dy + n(), visibility: 0.9 });
  const l = Math.max(0, lift), r = Math.max(0, -lift);
  lm[0] = p(0.5, 0.3);
  lm[11] = p(0.46, 0.4); lm[12] = p(0.54, 0.4);
  lm[23] = p(0.47, 0.6); lm[24] = p(0.53, 0.6);
  lm[25] = p(0.47, 0.78 - l); lm[26] = p(0.53, 0.78 - r);
  lm[27] = p(0.47, 0.95 - l * 0.6); lm[28] = p(0.53, 0.95 - r * 0.6);
  lm[15] = p(0.44, hands ? 0.2 : 0.55 - arm); lm[16] = p(0.56, hands ? 0.2 : 0.55 + arm);
  if (armOut === -1 || armOut === 2) lm[15] = p(0.15, 0.42);
  if (armOut === 1 || armOut === 2) lm[16] = p(0.85, 0.42);
  return lm;
}

// Бег на месте: тело подпрыгивает на ~10% длины корпуса, колени поочерёдно поднимаются
const jogging = (i) => {
  const phase = (i * FRAME / 60000) * 160 * Math.PI;
  return { dy: -0.02 * Math.abs(Math.sin(phase)), lift: 0.04 * Math.sin(phase), arm: 0.05 * Math.sin(phase) };
};

// Калибровка только стойкой (остальные пороги по умолчанию), как «Начать без ожидания»
function setup(aspect = 1) {
  const d = new MotionDetector(1);
  d.aspect = aspect;
  let t = 0;
  while (d.calStep === 'stand' && t < 5000) { d.calibrate(body(), t); t += FRAME; }
  assert.ok(d.forceCalibrate(body()), 'калибровка стойки должна пройти');
  return runner(d, () => t, (v) => { t = v; });
}

function runner(d, getT, setT) {
  let t = getT();
  return (frames, f) => {
    const ev = { jump: 0, squat: 0, pause: 0, lanes: new Set() };
    for (let i = 0; i < frames; i++) {
      const o = d.update(body(f(i)), t); t += FRAME;
      ev.jump += o.jump; ev.squat += o.squat; ev.pause += o.pauseToggle; ev.lanes.add(o.lane);
    }
    setT(t);
    return ev;
  };
}

test('стоя на месте с дрожанием точек: никаких действий', () => {
  const ev = setup()(150, () => ({ jitter: 0.004 }));
  assert.deepEqual([ev.jump, ev.squat, ev.pause], [0, 0, 0]);
  assert.deepEqual([...ev.lanes], [0]);
});

test('бег на месте не вызывает ложных прыжков, приседов и смены дорожки', () => {
  const ev = setup()(300, jogging);
  assert.deepEqual([ev.jump, ev.squat, ev.pause], [0, 0, 0]);
  assert.deepEqual([...ev.lanes], [0]);
});

test('прыжок распознаётся и во время бега на месте', () => {
  const run = setup();
  run(60, jogging);
  assert.equal(run(30, (i) => ({ dy: i > 5 && i < 15 ? -0.08 : 0 })).jump, 1);
});

test('прыжок, присед, шаг в сторону и руки вверх распознаются', () => {
  const run = setup();
  assert.equal(run(30, (i) => ({ dy: i > 5 && i < 15 ? -0.08 : 0 })).jump, 1);
  assert.ok(run(40, (i) => ({ dy: i > 5 && i < 30 ? 0.09 : 0 })).squat > 0);
  assert.ok(run(30, (i) => ({ dx: i > 5 ? -0.15 : 0 })).lanes.has(-1));
  assert.ok(run(30, (i) => ({ dx: i > 5 ? 0.15 : 0 })).lanes.has(1));
  assert.equal(run(60, () => ({ hands: true })).pause, 1);
});

test('широкий кадр 16:9: шаг в сторону на полкорпуса ловится, покачивание — нет', () => {
  const aspect = 16 / 9, torso = 0.2;
  const toX = (k) => (k * torso) / aspect; // k длин корпуса → доли ширины кадра
  const run = setup(aspect);
  assert.deepEqual([...run(40, (i) => ({ dx: toX(0.2) * Math.sin(i / 3) })).lanes], [0]);
  assert.ok(run(30, (i) => ({ dx: i > 5 ? -toX(0.55) : 0 })).lanes.has(-1));
  run(30, () => ({}));
  assert.ok(run(30, (i) => ({ dx: i > 5 ? toX(0.55) : 0 })).lanes.has(1));
});

// Пошаговая калибровка: человек показывает движения в своей амплитуде
function guided(moves, aspect = 1) {
  const d = new MotionDetector(1);
  d.aspect = aspect;
  let t = 0;
  const play = (frames, f) => { for (let i = 0; i < frames && !d.calibrated; i++) { d.calibrate(body(f(i)), t); t += FRAME; } };
  play(150, () => ({}));                       // стойка
  assert.equal(d.calStep, 'left');
  for (const step of ['left', 'right', 'jump', 'squat']) {
    play(20, () => ({}));                      // пауза между шагами
    assert.equal(d.calStep, step);
    play(80, moves[step]);
  }
  return { d, run: runner(d, () => t, (v) => { t = v; }) };
}

const pulse = (a, b, v) => (i) => (i > a && i < b ? v : 0);

test('пошаговая калибровка подстраивает пороги под маленькие движения', () => {
  // аккуратный человек: шаг в сторону 0,5 корпуса, прыжок 0,3, присед 0,4
  const { d, run } = guided({
    left: (i) => ({ dx: pulse(5, 30, -0.1)(i) }),
    right: (i) => ({ dx: pulse(5, 30, 0.1)(i) }),
    jump: (i) => ({ dy: pulse(5, 12, -0.06)(i) }),
    squat: (i) => ({ dy: pulse(5, 30, 0.08)(i) }),
  });
  assert.ok(d.calibrated);
  assert.ok(d.th.enterL < DEFAULT_THRESHOLDS.enterL && d.th.enterR < DEFAULT_THRESHOLDS.enterR);
  assert.ok(d.th.jumpUp < DEFAULT_THRESHOLDS.jumpUp);
  // теперь эти же небольшие движения в игре распознаются
  assert.ok(run(30, (i) => ({ dx: i > 5 ? -0.07 : 0 })).lanes.has(-1));
  run(20, () => ({}));
  assert.ok(run(30, (i) => ({ dx: i > 5 ? 0.07 : 0 })).lanes.has(1));
  run(20, () => ({}));
  assert.equal(run(30, (i) => ({ dy: pulse(5, 12, -0.05)(i) })).jump, 1);
  assert.ok(run(40, (i) => ({ dy: pulse(5, 30, 0.07)(i) })).squat > 0);
  // и бег на месте всё равно не даёт ложных действий
  const ev = run(300, jogging);
  assert.deepEqual([ev.jump, ev.squat, ev.pause, [...ev.lanes]], [0, 0, 0, [0]]);
});

test('пошаговая калибровка: размашистые движения поднимают пороги, покачивание не мешает', () => {
  const { d, run } = guided({
    left: (i) => ({ dx: pulse(5, 30, -0.25)(i) }),
    right: (i) => ({ dx: pulse(5, 30, 0.25)(i) }),
    jump: (i) => ({ dy: pulse(5, 12, -0.12)(i) }),
    squat: (i) => ({ dy: pulse(5, 30, 0.14)(i) }),
  });
  assert.ok(d.th.enterL > DEFAULT_THRESHOLDS.enterL);
  assert.deepEqual([...run(60, (i) => ({ dx: 0.06 * Math.sin(i / 4) })).lanes], [0]);
});

test('если движение не показали, шаг пропускается по таймауту с порогом по умолчанию', () => {
  const d = new MotionDetector(1);
  let t = 0;
  while (!d.calibrated && t < 60000) { d.calibrate(body(), t); t += FRAME; }
  assert.ok(d.calibrated);
  assert.deepEqual(d.th, DEFAULT_THRESHOLDS);
});

test('рука в сторону меняет дорожку на одну, повторно — после того как опустил', () => {
  const run = setup();
  const lanes = (ev) => [...ev.lanes].sort();
  assert.ok(run(10, () => ({ armOut: -1 })).lanes.has(-1));
  assert.deepEqual(lanes(run(20, () => ({}))), [-1], 'опустил руку — остаёмся на левой');
  run(10, () => ({ armOut: 1 })); run(10, () => ({}));
  assert.deepEqual(lanes(run(5, () => ({}))), [0]);
  run(10, () => ({ armOut: 1 })); run(10, () => ({}));
  assert.deepEqual(lanes(run(5, () => ({}))), [1]);
});

test('шаг и рука в одну сторону — одно действие, а не два', () => {
  const run = setup();
  // встали справа шагом
  run(20, () => ({ dx: 0.15 }));
  assert.deepEqual([...run(5, () => ({ dx: 0.15 })).lanes], [1]);
  // шаг обратно в центр вместе с левой рукой: должны оказаться в центре, а не слева
  const ev = run(20, () => ({ dx: 0, armOut: -1 }));
  run(10, () => ({}));
  assert.deepEqual([...run(5, () => ({})).lanes], [0]);
  assert.ok(!ev.lanes.has(-1));
});

test('обе руки в стороны, руки вверх и бег на месте не меняют дорожку', () => {
  const run = setup();
  assert.deepEqual([...run(30, () => ({ armOut: 2 })).lanes], [0]);
  assert.deepEqual([...run(30, () => ({ hands: true })).lanes], [0]);
  assert.deepEqual([...run(200, jogging).lanes], [0]);
});
