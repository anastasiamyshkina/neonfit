import { test } from 'node:test';
import assert from 'node:assert/strict';
import { dailyMinutes, weeklyMinutes, streak, summary, mergeHistory, weekStart } from '../js/progress.js';

const at = (y, m, d, h = 12) => new Date(y, m - 1, d, h).toISOString();
const run = (date, min, extra = {}) => ({ date, mode: 'training', players: 1, results: [{ time: min * 60, dist: min * 1000, score: min * 100, coins: min, kcal: min * 8 }], ...extra });
const now = new Date(2026, 11, 10, 18); // среда, 10 декабря

const H = [run(at(2026, 12, 1), 10), run(at(2026, 12, 8), 5), run(at(2026, 12, 9), 20), run(at(2026, 12, 10, 9), 15, { mode: 'classic' })];

test('минуты по дням и по неделям', () => {
  const d = dailyMinutes(H, now, 7);
  assert.equal(d.length, 7);
  assert.deepEqual(d.slice(-3).map((x) => x.mins), [5, 20, 15]);
  const w = weeklyMinutes(H, now, 2);
  assert.deepEqual(w.map((x) => x.mins), [10, 40]);
  assert.equal(weekStart(now).getDay(), 1);
});

test('серия дней подряд', () => {
  assert.equal(streak(H, now), 3);
  assert.equal(streak(H, new Date(2026, 11, 11, 10)), 3, 'вчера была тренировка — серия жива');
  assert.equal(streak(H, new Date(2026, 11, 13)), 0);
  assert.equal(streak([], now), 0);
});

test('итоги и рекорды', () => {
  const s = summary(H, now);
  assert.equal(s.count, 4);
  assert.equal(s.minutes, 50);
  assert.equal(s.weekMinutes, 40);
  assert.equal(s.weekCount, 3);
  assert.equal(s.kcal, 400);
  assert.equal(s.records.training, 2000);
  assert.equal(s.records.classic, 1500);
});

test('импорт без дублей', () => {
  const m = mergeHistory(H, [H[1], run(at(2026, 11, 20), 7), { junk: true }]);
  assert.equal(m.length, 5);
  assert.equal(m[0].date, at(2026, 11, 20));
});
