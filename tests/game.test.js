import { test } from 'node:test';
import assert from 'node:assert/strict';
import { RunnerGame } from '../js/game.js';

// Автопилот, который видит препятствия заранее и всегда реагирует правильно
function autopilot(g) {
  const near = g.obstacles.filter((o) => !o.hit && !o.passed && o.z > g.dist && (o.z - g.dist) / Math.max(1, g.speed) < 0.6);
  for (const o of near) {
    const row = g.obstacles.filter((x) => Math.abs(x.z - o.z) < 0.1);
    const mine = row.find((x) => x.lane === g.lane);
    if (!mine) continue;
    const timeTo = (mine.z - g.dist) / Math.max(1, g.speed); // секунд до препятствия
    if (mine.type === 'block') g.setLane([0, 1, 2].find((l) => !row.some((x) => x.lane === l && x.type === 'block')));
    else if (mine.type === 'low' && timeTo < 0.25) g.jump();
    else if (mine.type === 'high' && timeTo < 0.3) g.duck(0.5);
  }
}

test('трасса всегда проходима: автопилот бежит 2 минуты без столкновений', () => {
  for (const seed of [1, 2, 3, 42, 777]) {
    const g = new RunnerGame({ mode: 'classic', seed });
    for (let i = 0; i < 60 * 120 && !g.over; i++) { autopilot(g); g.update(1 / 60); }
    assert.equal(g.hits, 0, `seed ${seed}`);
    assert.ok(g.coins > 0);
  }
});

test('«Классика» заканчивается на первом столкновении', () => {
  const g = new RunnerGame({ mode: 'classic', seed: 3 });
  for (let i = 0; i < 60 * 120 && !g.over; i++) g.update(1 / 60);
  assert.ok(g.over);
  assert.equal(g.hits, 1);
});

test('«Тренировка» идёт до конца таймера, ошибка стоит 10 монет', () => {
  const g = new RunnerGame({ mode: 'training', durationSec: 30, seed: 5 });
  g.coins = 25;
  g._hit({ hit: false });
  assert.equal(g.coins, 15);
  assert.ok(g.slowT > 0 && g.invulnT > 0 && !g.over);
  while (!g.over) g.update(1 / 60);
  assert.ok(g.time >= 30);
});

test('одинаковый seed даёт одинаковую трассу (честно для двоих)', () => {
  const a = new RunnerGame({ seed: 99 }), b = new RunnerGame({ seed: 99 });
  for (let i = 0; i < 600; i++) { a.update(1 / 60); b.update(1 / 60); }
  assert.deepEqual(a.obstacles.map((o) => [o.z, o.lane, o.kind]), b.obstacles.map((o) => [o.z, o.lane, o.kind]));
});

test('подсказка-стрелка ведёт без столкновений: только по hint() две минуты', () => {
  for (const seed of [1, 5, 42]) {
    const g = new RunnerGame({ mode: 'classic', seed });
    const seen = new Set();
    for (let i = 0; i < 60 * 120 && !g.over; i++) {
      const h = g.hint();
      if (h) {
        seen.add(h.action);
        if (h.action === 'left') g.moveLane(-1);
        else if (h.action === 'right') g.moveLane(1);
        else if (h.action === 'jump' && h.timeTo < 0.2) g.jump();
        else if (h.action === 'duck' && h.timeTo < 0.3) g.duck(0.5);
      }
      g.update(1 / 60);
    }
    assert.equal(g.hits, 0, `seed ${seed}`);
    assert.ok(seen.has('jump') && seen.has('duck') && (seen.has('left') || seen.has('right')), [...seen].join());
  }
});
