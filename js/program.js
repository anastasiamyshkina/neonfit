// Программа скорости. Скорость не зависит от того, как двигается игрок:
// считаем, что он бежит на месте в темпе персонажа, а сам отвечает только
// за смену дорожки, прыжки и приседания.
//
// Основа: бодрый старт и ускорение ступеньками каждые 10 секунд
// (каждая ступенька прибавляет 10% от стартовой скорости).
// В тренировках на 10–20 минут поверх этого идут интервалы по 3 минуты
// (быстрее / отдых), чтобы нагрузка менялась.

export const START_SPEED = 12;  // м/с на старте
export const STEP_EVERY = 10;   // с, как часто персонаж ускоряется
export const STEP_GAIN = START_SPEED * 0.1; // м/с, +10% от старта за ступеньку
export const MAX_SPEED = 42;    // м/с, потолок разгона (≈ к 4-й минуте, без интервального множителя)

const STEP_RAMP = 1;      // с, за сколько плавно набирается очередная ступенька
const BLOCK = 180;        // с, длина интервала в длинных тренировках
const FINISH = 60;        // с, последняя минута длинной тренировки — финишный рывок
const BLEND = 4;          // с, плавная смена множителя между интервалами

// Интервалы по 3 минуты: множитель к базовой скорости
const INTERVALS = [
  { mult: 0.85, label: 'warmup' },
  { mult: 0.95, label: 'tempo' },
  { mult: 1.0, label: 'faster' },
  { mult: 1.05, label: 'fast' },
  { mult: 0.75, label: 'rest' },
  { mult: 1.05, label: 'fast' },
  { mult: 1.1, label: 'peak' },
  { mult: 0.75, label: 'rest' },
];
const REPEAT_FROM = 5; // после первого круга повторяем «быстро → максимум → отдых»
const FINISH_STAGE = { mult: 1.1, label: 'finish' };

// Базовая скорость: ступенька каждые STEP_EVERY секунд, без рывков
export function baseSpeed(t) {
  const k = Math.floor(t / STEP_EVERY);
  const steps = k === 0 ? 0 : k - 1 + Math.min(1, (t - k * STEP_EVERY) / STEP_RAMP);
  return Math.min(MAX_SPEED, START_SPEED + STEP_GAIN * steps);
}

function intervalAt(i) {
  if (i < INTERVALS.length) return INTERVALS[i];
  const cycle = INTERVALS.length - REPEAT_FROM;
  return INTERVALS[REPEAT_FROM + ((i - REPEAT_FROM) % cycle)];
}

// Этап длинной тренировки в момент t: { mult, label, start, end }
function stageAt(t, duration) {
  const finishAt = duration - FINISH;
  if (t >= finishAt) return { ...FINISH_STAGE, start: finishAt, end: duration };
  const i = Math.floor(t / BLOCK);
  return { ...intervalAt(i), start: i * BLOCK, end: Math.min(finishAt, (i + 1) * BLOCK) };
}

// Состояние программы в момент t (секунды от старта).
// Возвращает { speed, level, label, nextIn }; label — ключ этапа для перевода в интерфейсе:
//   speed — м/с, level — 0…1 для полосы на экране, nextIn — секунд до смены этапа или null.
export function programAt(t, { mode = 'training', duration = 300 } = {}) {
  const base = baseSpeed(t);
  let mult = 1, label = 'ramp', nextIn = null;
  if (mode === 'training' && duration > 300) {
    const cur = stageAt(t, duration);
    mult = cur.mult; label = cur.label; nextIn = Math.max(0, cur.end - t);
    if (cur.start > 0 && t - cur.start < BLEND) {
      const prev = stageAt(cur.start - 0.001, duration);
      mult = prev.mult + (cur.mult - prev.mult) * ((t - cur.start) / BLEND);
    }
  } else if (base >= MAX_SPEED) {
    label = 'max';
  }
  const speed = base * mult;
  const level = Math.max(0, Math.min(1, (speed - START_SPEED * 0.75) / (MAX_SPEED * 1.1 - START_SPEED * 0.75)));
  return { speed, level, label, nextIn };
}
