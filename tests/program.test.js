import { test } from 'node:test';
import assert from 'node:assert/strict';
import { programAt, baseSpeed, START_SPEED, STEP_EVERY, STEP_GAIN, MAX_SPEED } from '../js/program.js';

test('быстрый старт и ускорение каждые 10 секунд', () => {
  assert.equal(baseSpeed(0), START_SPEED);
  assert.equal(baseSpeed(STEP_EVERY - 0.1), START_SPEED);
  assert.ok(Math.abs(baseSpeed(STEP_EVERY * 3 + 2) - (START_SPEED + 3 * STEP_GAIN)) < 1e-9);
  assert.equal(baseSpeed(3600), MAX_SPEED);
});

test('5 минут: скорость только растёт', () => {
  let prev = 0;
  for (let t = 0; t < 300; t += 0.5) {
    const s = programAt(t, { duration: 300 }).speed;
    assert.ok(s >= prev); prev = s;
  }
  assert.ok(programAt(299, { duration: 300 }).speed > START_SPEED + 20);
});

test('15 минут: интервалы по 3 минуты, есть отдых, последняя минута — финишный рывок', () => {
  const at = (t) => programAt(t, { duration: 900 });
  assert.equal(at(60).label, 'warmup');
  assert.equal(at(200).label, 'tempo');
  assert.equal(at(13 * 60).label, 'rest');
  assert.equal(at(850).label, 'finish');
  assert.ok(at(13 * 60).speed < at(11 * 60).speed, 'в отдыхе медленнее');
  assert.equal(programAt(100, { duration: 120 }).label, 'ramp', 'короткие тренировки — просто разгон');
  assert.ok(at(13 * 60).nextIn > 0);
});

test('скорость меняется плавно, без рывков за кадр', () => {
  for (const duration of [120, 180, 300, 600, 900]) {
    let prev = programAt(0, { duration }).speed;
    for (let t = 1 / 60; t < duration; t += 1 / 60) {
      const cur = programAt(t, { duration }).speed;
      assert.ok(Math.abs(cur - prev) < 0.5, `рывок на ${t.toFixed(2)} с при ${duration} с`);
      prev = cur;
    }
  }
});

test('«Классика» только ускоряется', () => {
  let prev = 0;
  for (let t = 0; t < 900; t += 1) {
    const s = programAt(t, { mode: 'classic' }).speed;
    assert.ok(s >= prev); prev = s;
  }
});
