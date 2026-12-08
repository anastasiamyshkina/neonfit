// Прогресс тренировок: чистые функции над историей из localStorage.
// Запись истории: { date: ISO, mode, duration?, players, control, results: [stats игрока 1, игрока 2?] }.
// Считаем прогресс по игроку 1: это владелец ноутбука, второй игрок — гость.

const DAY = 24 * 60 * 60 * 1000;

export function dayStart(d) { const x = new Date(d); x.setHours(0, 0, 0, 0); return x; }

// Понедельник текущей недели
export function weekStart(d) {
  const x = dayStart(d);
  x.setDate(x.getDate() - ((x.getDay() + 6) % 7));
  return x;
}

const mine = (r) => r.results?.[0] || {};
const minutesOf = (r) => (mine(r).time || 0) / 60;

// Минуты по дням за последние n дней (последний — сегодня)
export function dailyMinutes(history, now = new Date(), n = 7) {
  const today = dayStart(now);
  const out = [];
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(today); d.setDate(d.getDate() - k);
    const next = new Date(d); next.setDate(next.getDate() + 1);
    const mins = history.filter((r) => { const t = new Date(r.date); return t >= d && t < next; })
      .reduce((a, r) => a + minutesOf(r), 0);
    out.push({ date: d, mins });
  }
  return out;
}

// Минуты по неделям (пн–вс) за последние n недель
export function weeklyMinutes(history, now = new Date(), n = 8) {
  const cur = weekStart(now);
  const out = [];
  for (let k = n - 1; k >= 0; k--) {
    const d = new Date(cur); d.setDate(d.getDate() - 7 * k);
    const next = new Date(d); next.setDate(next.getDate() + 7);
    const mins = history.filter((r) => { const t = new Date(r.date); return t >= d && t < next; })
      .reduce((a, r) => a + minutesOf(r), 0);
    out.push({ date: d, mins });
  }
  return out;
}

// Серия: сколько дней подряд были тренировки (сегодня или вчера — серия ещё жива)
export function streak(history, now = new Date()) {
  const days = new Set(history.map((r) => dayStart(r.date).getTime()));
  let d = dayStart(now);
  if (!days.has(d.getTime())) d = new Date(d.getTime() - DAY);
  let n = 0;
  while (days.has(d.getTime())) { n++; d = dayStart(new Date(d.getTime() - DAY / 2)); }
  return n;
}

// Итоги за всё время и за текущую неделю
export function summary(history, now = new Date(), kcalOf = (s) => s.kcal || 0) {
  const ws = weekStart(now);
  const week = history.filter((r) => new Date(r.date) >= ws);
  const sum = (list, f) => list.reduce((a, r) => a + f(r), 0);
  const best = (mode, f) => Math.max(0, ...history.filter((r) => !mode || r.mode === mode).map((r) => f(mine(r)) || 0));
  return {
    count: history.length,
    minutes: sum(history, minutesOf),
    kcal: sum(history, (r) => kcalOf(mine(r))),
    distKm: sum(history, (r) => mine(r).dist || 0) / 1000,
    weekCount: week.length,
    weekMinutes: sum(week, minutesOf),
    streak: streak(history, now),
    records: {
      training: best('training', (s) => s.score),
      classic: best('classic', (s) => s.score),
      dist: best(null, (s) => s.dist),
      coins: best(null, (s) => s.coins),
    },
  };
}

// Слияние при импорте: без дублей по дате и режиму, по возрастанию даты
export function mergeHistory(a, b) {
  const key = (r) => `${r.date}|${r.mode}`;
  const map = new Map();
  for (const r of [...a, ...b]) if (r && r.date && Array.isArray(r.results)) map.set(key(r), r);
  return [...map.values()].sort((x, y) => new Date(x.date) - new Date(y.date));
}
