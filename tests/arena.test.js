import { test } from 'node:test';
import assert from 'node:assert/strict';
import { BoxingGame, WINDOW_GOOD } from '../js/boxing.js';
import { PoseGame, POSES, poseSkeleton } from '../js/poseflow.js';
import { describePose, matchPose, segAngle, angleDiff, ArenaDetector } from '../js/gestures.js';

// ---------- BoxBeat ----------

// Идеальный игрок: бьёт нужной рукой ровно в бит, приседает и прыгает вовремя
function perfectBoxer(g) {
  for (const tg of g.targets) {
    if (tg.result || Math.abs(tg.t - g.time) > 0.01) continue;
    if (tg.kind === 'L' || tg.kind === 'R') g.punch(tg.kind);
    if (tg.kind === 'duck') g.duck(0.3);
    if (tg.kind === 'jump') g.jump(0.3);
  }
}

test('BoxBeat: мишени идут в такт, идеальный игрок не промахивается', () => {
  for (const level of ['easy', 'medium', 'hard']) {
    const g = new BoxingGame({ level, durationSec: 60, seed: 5 });
    const step = 1 / 200;
    for (let i = 0; i < 60 / step && !g.over; i++) { g.update(step); perfectBoxer(g); }
    const s = g.stats();
    assert.ok(g.over, level);
    assert.ok(s.hits > 20, `${level}: ${s.hits} попаданий`);
    assert.equal(s.misses, 0, level);
    assert.ok(s.maxCombo === s.hits);
    assert.ok(g.multiplier <= 8);
  }
});

test('BoxBeat: на каждый бит не больше одной мишени, у приседа и прыжка есть свободное место', () => {
  const g = new BoxingGame({ level: 'hard', durationSec: 120, seed: 9 });
  const all = new Map();
  for (let i = 0; i < 120 * 60; i++) { g.update(1 / 60); for (const tg of g.targets) all.set(tg.id, tg); }
  const list = [...all.values()].sort((a, b) => a.t - b.t);
  for (let i = 1; i < list.length; i++) {
    const gap = list[i].t - list[i - 1].t;
    assert.ok(gap >= g.beat - 1e-6, 'мишени не накладываются');
    const special = ['duck', 'jump'];
    if (special.includes(list[i].kind) || special.includes(list[i - 1].kind)) assert.ok(gap >= 2 * g.beat - 1e-6);
  }
  assert.ok(list.some((x) => x.kind === 'duck') && list.some((x) => x.kind === 'jump'));
});

test('BoxBeat: неверная рука и бездействие — промах; в челлендже кончаются жизни', () => {
  const g = new BoxingGame({ mode: 'classic', lives: 3, seed: 2 });
  for (let i = 0; i < 60 * 60 && !g.over; i++) {
    g.update(1 / 60);
    for (const tg of g.targets) if (!tg.result && Math.abs(tg.t - g.time) < 0.02 && tg.kind === 'L') g.punch('R');
  }
  assert.ok(g.over);
  assert.equal(g.lives, 0);
  assert.equal(g.stats().hits, 0);
});

test('BoxBeat: удар в пределах окна засчитан, за окном — нет', () => {
  const g = new BoxingGame({ seed: 1 });
  while (!g.targets.some((t) => t.kind === 'L' || t.kind === 'R')) g.update(0.01);
  const tg = g.targets.find((t) => t.kind === 'L' || t.kind === 'R');
  while (g.time < tg.t - WINDOW_GOOD - 0.05) g.update(0.01);
  g.punch(tg.kind);
  assert.equal(tg.result, null, 'слишком рано');
  while (g.time < tg.t - 0.05) g.update(0.01);
  g.punch(tg.kind);
  assert.equal(tg.result, 'hit');
  assert.equal(tg.quality, 'perfect');
});

// ---------- распознавание поз ----------

const IDX = { lSh: 11, rSh: 12, lEl: 13, rEl: 14, lWr: 15, rWr: 16, lHip: 23, rHip: 24, lKn: 25, rKn: 26, lAn: 27, rAn: 28 };
// Точки силуэта → «кадр камеры» MediaPipe (0..1, y вниз) с заданным соотношением сторон
function landmarksFor(id, aspect = 16 / 9, shift = { x: 0, y: 0 }) {
  const { pts } = poseSkeleton(id);
  const scale = 0.22;
  const lm = Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, z: 0, visibility: 0 }));
  for (const [k, i] of Object.entries(IDX)) {
    const [x, y] = pts[k];
    lm[i] = { x: 0.5 + shift.x + (x * scale) / aspect, y: 0.9 + shift.y - y * scale, z: 0, visibility: 0.99 };
  }
  const head = pts.head;
  lm[0] = { x: 0.5 + (head[0] * scale) / aspect, y: 0.9 - head[1] * scale, z: 0, visibility: 0.99 };
  return lm;
}

test('углы сегментов: 0° вправо, 90° вверх, учёт соотношения сторон', () => {
  assert.equal(Math.round(segAngle({ x: 0.5, y: 0.5 }, { x: 0.6, y: 0.5 })), 0);
  assert.equal(Math.round(segAngle({ x: 0.5, y: 0.5 }, { x: 0.5, y: 0.4 })), 90);
  assert.equal(Math.round(segAngle({ x: 0.5, y: 0.5 }, { x: 0.4, y: 0.5 })), 180);
  assert.equal(Math.round(segAngle({ x: 0, y: 0 }, { x: 0.1, y: -0.1 }, 1)), 45);
  assert.equal(angleDiff(350, 10), 20);
});

test('каждая поза узнаётся по своему силуэту и не путается с другими', () => {
  const aspect = 16 / 9;
  const base = { hipY: 0.9 - poseSkeleton('none').pts.hip[1] * 0.22, torso: 0.22 };
  for (const id of Object.keys(POSES)) {
    const own = describePose(landmarksFor(id, aspect), aspect, base);
    const self = matchPose(own, POSES[id].match);
    assert.ok(self > 0.9, `${id} совпадает сама с собой: ${self.toFixed(2)}`);
    const stand = describePose(landmarksFor('none', aspect), aspect, base);
    assert.ok(matchPose(stand, POSES[id].match) < 0.6, `${id}: стойка не проходит`);
  }
  // похожие позы различаются
  const star = describePose(landmarksFor('star', aspect), aspect, base);
  assert.ok(matchPose(star, POSES.armsUp.match) < 0.5);
  assert.ok(matchPose(star, POSES.tpose.match) < 0.6);
});

test('ArenaDetector: стойка, затем удар рукой вперёд, присед и прыжок', () => {
  const d = new ArenaDetector(1); d.aspect = 16 / 9;
  const stand = landmarksFor('none');
  let t = 0;
  while (!d.calibrated && t < 3000) { d.calibrate(stand, t); t += 33; }
  assert.ok(d.calibrated);
  assert.equal(d.update(stand, (t += 33)).punchL, false);
  // левая кисть у подбородка и далеко впереди плеча по глубине
  const punch = landmarksFor('none');
  punch[15] = { ...punch[11], y: punch[11].y + 0.02, z: -0.2, visibility: 0.99 };
  const r = d.update(punch, (t += 33));
  assert.equal(r.punchL, true); assert.equal(r.punchR, false);
  assert.equal(d.update(punch, (t += 33)).punchL, false, 'держать руку — не новый удар');
  d.update(stand, (t += 300));
  assert.equal(d.update(punch, (t += 33)).punchL, true, 'вернул в защиту и ударил снова');
  // присед: всё тело ниже на 0,4 корпуса
  const low = landmarksFor('none', 16 / 9, { x: 0, y: 0.09 });
  let sq = false; for (let k = 0; k < 4; k++) sq = d.update(low, (t += 33)).squat;
  assert.ok(sq);
  for (let k = 0; k < 4; k++) d.update(stand, (t += 33));
  const high = landmarksFor('none', 16 / 9, { x: 0, y: -0.07 });
  let jumped = false; for (let k = 0; k < 4; k++) jumped ||= d.update(high, (t += 33)).jump;
  assert.ok(jumped);
});

// ---------- PoseFlow ----------

test('PoseFlow: игрок с клавиатуры проходит все стены, без позы — промах', () => {
  const g = new PoseGame({ durationSec: 90, seed: 3 });
  for (let i = 0; i < 90 * 60 && !g.over; i++) {
    const w = g.nextWall();
    if (w && w.t - g.time < 0.3) g.keyPoseOn(w.pose);
    g.update(1 / 60);
  }
  const s = g.stats();
  assert.ok(s.walls >= 15, `${s.walls} стен`);
  assert.equal(s.misses, 0);

  const idle = new PoseGame({ mode: 'classic', seed: 3, lives: 3 });
  for (let i = 0; i < 60 * 60 && !idle.over; i++) idle.update(1 / 60);
  assert.ok(idle.over); assert.equal(idle.stats().walls, 0);
});

test('PoseFlow: поза с камеры засчитывается по точности', () => {
  const aspect = 16 / 9;
  const base = { hipY: 0.9 - poseSkeleton('none').pts.hip[1] * 0.22, torso: 0.22 };
  const g = new PoseGame({ seed: 11, durationSec: 60 });
  for (let i = 0; i < 60 * 60 && !g.over; i++) {
    const w = g.nextWall();
    g.setPose(w && w.t - g.time < 0.5 ? describePose(landmarksFor(w.pose, aspect), aspect, base) : null);
    g.update(1 / 60);
  }
  assert.ok(g.stats().walls > 8);
  assert.equal(g.stats().misses, 0);
  assert.ok(g.stats().perfect > 0);
});
