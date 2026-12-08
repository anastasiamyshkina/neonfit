import { World } from './world.js';
import { RunnerGame } from './game.js';
import { MotionDetector } from './motion.js';
import { Sound } from './audio.js';
import { CHARACTERS } from './characters.js';
import { dailyMinutes, weeklyMinutes, summary, mergeHistory } from './progress.js';

const $ = (s) => document.querySelector(s);
const settings = loadSettings();
const sound = new Sound();
sound.enabled = settings.sound;
const world = new World($('#stage'));
const video = $('#video');
let tracker = null; // PoseTracker, грузится только для режима «Камера»

let state = 'menu';
let games = [];
let detectors = [new MotionDetector(settings.sens), new MotionDetector(settings.sens)];
let countdown = 0, lastT = performance.now(), lostSince = [null, null], pauseReason = '';
let resultsSaved = false;

// ------------------------------- меню -------------------------------------
// Главный экран: кнопка «Играть» и четыре карточки-сводки. Клик по карточке
// открывает раздел целиком поверх экрана (#sheet).
const MODE_INFO = {
  training: { name: 'Тренировка', icon: 'i-dumbbell', thumb: 'thumb-2' },
  classic: { name: 'Быстрый забег', icon: 'i-bolt', thumb: 'thumb-1' },
};
const CHAR_DESC = { guy: 'Худи, джоггеры, кроссовки', girl: 'Светлая куртка, топ, широкие карго' };

function initMenu() {
  // Группы выбора: контейнер с data-key, внутри кнопки с data-val
  document.querySelectorAll('#sheet [data-key]').forEach((group) => {
    const key = group.dataset.key;
    const buttons = group.querySelectorAll('[data-val]');
    buttons.forEach((b) => {
      b.classList.toggle('on', String(settings[key]) === b.dataset.val);
      b.onclick = () => {
        settings[key] = isNaN(+b.dataset.val) ? b.dataset.val : +b.dataset.val;
        buttons.forEach((x) => x.classList.toggle('on', x === b));
        updateMenu(); saveSettings();
      };
    });
  });
  document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openSheet(b.dataset.open); });
  $('#sheet-close').onclick = closeSheet;
  $('#sheet').onclick = (e) => { if (e.target.id === 'sheet') closeSheet(); };

  // Прогресс: цель на неделю, период графика, файл истории
  $('#goal-select').value = String(settings.weeklyGoal);
  $('#goal-select').onchange = (e) => { settings.weeklyGoal = +e.target.value; saveSettings(); updateMenu(); };
  document.querySelectorAll('#chart-range [data-range]').forEach((b) => {
    b.onclick = () => {
      chartRange = b.dataset.range;
      document.querySelectorAll('#chart-range [data-range]').forEach((x) => x.classList.toggle('on', x === b));
      updateProgress();
    };
  });
  $('#btn-export').onclick = exportHistory;
  $('#btn-import').onclick = () => $('#import-file').click();
  $('#import-file').onchange = importHistory;
  $('#btn-clear').onclick = clearHistory;

  $('#btn-pause').onclick = () => pause('Пауза');
  $('#sens').value = settings.sens; $('#sens-val').textContent = settings.sens.toFixed(1);
  $('#sens').oninput = (e) => {
    settings.sens = +e.target.value; $('#sens-val').textContent = settings.sens.toFixed(1);
    detectors.forEach((d) => d.setSensitivity(settings.sens)); saveSettings(); updateSummaries();
  };
  $('#sound').checked = settings.sound;
  $('#sound').onchange = (e) => { settings.sound = e.target.checked; sound.setEnabled(settings.sound); saveSettings(); updateSummaries(); };
  $('#weight').value = settings.weight;
  $('#weight').onchange = (e) => { settings.weight = +e.target.value || 65; saveSettings(); updateMenu(); };
  const start = () => { closeSheet(); $('#menu-error').classList.add('hidden'); startSetup(); };
  $('#btn-start').onclick = start;
  $('#btn-start-2').onclick = start;
  $('#btn-setup-back').onclick = () => toMenu();
  $('#btn-setup-skip').onclick = () => {
    for (let i = 0; i < settings.players; i++) if (!detectors[i].calibrated) { detectors[i].aspect = tracker?.aspect ?? 16 / 9; detectors[i].forceCalibrate(tracker?.players[i]); }
    beginCountdown();
  };
  $('#btn-resume').onclick = () => resume();
  $('#btn-recal').onclick = () => { detectors.forEach((d) => d.reset()); startSetup(true); };
  $('#btn-quit').onclick = () => toMenu();
  $('#btn-again').onclick = () => startSetup(true);
  $('#btn-menu').onclick = () => toMenu();
  updateMenu();
}

function openSheet(page) {
  document.querySelectorAll('.sheet-page').forEach((p) => p.classList.toggle('on', p.dataset.page === page));
  $('#sheet').classList.remove('hidden');
  if (page === 'character') renderCharacterPick();
  if (page === 'progress') updateProgress();
  clearArmed = false; $('#btn-clear').textContent = 'Очистить историю';
}
function closeSheet() { $('#sheet').classList.add('hidden'); }
const sheetOpen = () => !$('#sheet').classList.contains('hidden');

function updateMenu() {
  // смена локации: пересобираем фоновый забег в меню
  if (world.sceneName !== settings.scene) { world.setScene(settings.scene); menuGame = null; }
  $('.tagline').textContent = settings.scene === 'nature' ? 'кардио-забег по лугам на рассвете' : 'кардио-забег по городу на закате';
  $('#group-duration').style.display = settings.mode === 'training' ? '' : 'none';
  $('#mode-hint').textContent = settings.mode === 'training'
    ? (settings.duration <= 300
      ? 'Ускорение каждые 10 секунд. Столкновение отнимает 10 звёзд, но забег продолжается.'
      : 'Ускорение каждые 10 секунд и интервалы по 3 минуты с отдыхом. Столкновение отнимает 10 звёзд, но забег продолжается.')
    : 'Бег до первого столкновения, каждые 10 секунд быстрее.';
  updateSummaries();
  updateCharacterCard();
  updateProgress();
}

// Короткие сводки на карточках главного экрана
function updateSummaries() {
  const m = MODE_INFO[settings.mode];
  const parts = [
    settings.scene === 'nature' ? 'природа' : 'город',
    settings.mode === 'training' ? `${settings.duration / 60} мин` : 'до столкновения',
    settings.players > 1 ? 'вдвоём' : 'один игрок',
    settings.control === 'camera' ? 'камера' : 'клавиатура',
  ];
  $('#sum-mode').innerHTML = `<span class="thumb ${m.thumb}"><svg class="ic"><use href="#${m.icon}"/></svg></span>
    <span><b>${m.name}</b><small>${settings.mode === 'training' ? 'На время, с интервалами' : 'На рекорд'}</small></span>`;
  $('#sum-chips').innerHTML = parts.map((p) => `<span class="chip">${p}</span>`).join('');
  $('#play-summary').innerHTML = `${m.name} · ${parts.join(' · ')}<small>Изменить режим</small>`;
  $('#sum-settings').innerHTML = [
    ['Чувствительность', settings.sens.toFixed(1)],
    ['Звук', settings.sound ? 'вкл' : 'выкл'],
    ['Вес', settings.weight + ' кг'],
  ].map(([k, v]) => `<span>${k}</span><span>${v}</span>`).join('');
}

// Прогресс: сводка на карточке и подробный раздел
let chartRange = '7';
const WD = ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'];
const plural = (n, one, few, many) => {
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
};
function updateProgress() {
  const h = loadHistory();
  const s = summary(h, new Date(), (x) => x.kcal ?? kcalFor(x));
  const goal = settings.weeklyGoal;
  const wk = Math.round(s.weekMinutes);
  const pct = Math.min(100, (s.weekMinutes / goal) * 100);

  // карточка
  $('#sum-goal-text').textContent = `${wk} из ${goal} мин за неделю`;
  $('#sum-streak').textContent = s.streak ? `🔥 ${s.streak} ${plural(s.streak, 'день', 'дня', 'дней')}` : '';
  $('#sum-goal-fill').style.width = pct + '%';
  const days = dailyMinutes(h, new Date(), 7);
  const maxD = Math.max(10, ...days.map((d) => d.mins));
  $('#week-chart').innerHTML = days.map((d) => `<div class="week-col" title="${Math.round(d.mins)} мин">
      <div class="week-bar ${d.mins ? '' : 'empty'}" style="height:${Math.max(4, (d.mins / maxD) * 100)}%"></div>
      <div class="week-day">${WD[d.date.getDay()]}</div></div>`).join('');

  // подробный раздел
  $('#goal-text').textContent = wk >= goal ? `Цель недели выполнена: ${wk} мин 🎉` : `${wk} из ${goal} мин на этой неделе`;
  $('#goal-fill').style.width = pct + '%';
  $('#st-streak').textContent = s.streak;
  $('#st-count').textContent = s.count;
  $('#st-min').textContent = Math.round(s.minutes);
  $('#st-km').textContent = s.distKm.toFixed(1);
  $('#st-kcal').textContent = Math.round(s.kcal);
  let cols;
  if (chartRange === 'w') {
    cols = weeklyMinutes(h, new Date(), 8).map((w) => ({ mins: w.mins, lbl: `${w.date.getDate()}.${String(w.date.getMonth() + 1).padStart(2, '0')}` }));
  } else {
    const n = +chartRange;
    cols = dailyMinutes(h, new Date(), n).map((d, i) => ({ mins: d.mins, lbl: n === 7 ? WD[d.date.getDay()] : (i % 5 === 4 || i === n - 1 ? String(d.date.getDate()) : '') }));
  }
  const maxC = Math.max(10, ...cols.map((c) => c.mins));
  $('#big-chart').innerHTML = cols.map((c) => `<div class="col" title="${Math.round(c.mins)} мин">
      <div class="val">${c.mins && cols.length <= 8 ? Math.round(c.mins) : ''}</div>
      <div class="bar ${c.mins ? '' : 'empty'}" style="height:${Math.max(3, (c.mins / maxC) * 100)}%"></div>
      <div class="lbl">${c.lbl}</div></div>`).join('');
  $('#records').innerHTML = h.length
    ? `Рекорды: тренировка <b>${s.records.training.toLocaleString('ru-RU')}</b> очков · быстрый забег <b>${s.records.classic.toLocaleString('ru-RU')}</b> · дистанция <b>${Math.round(s.records.dist).toLocaleString('ru-RU')} м</b> · звёзды <b>${s.records.coins}</b>`
    : 'Пока нет результатов. Первая пробежка ждёт.';
  const recent = h.slice(-15).reverse();
  $('#hist-list').innerHTML = recent.length ? recent.map((r) => {
    const x = r.results[0], d = new Date(r.date);
    const when = d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    return `<div class="hist-item"><span>${when}</span><span>${MODE_INFO[r.mode]?.name || r.mode}${r.players > 1 ? ' · вдвоём' : ''}</span>
      <span>${fmtTime(x.time)}</span><span>${x.score.toLocaleString('ru-RU')} <span class="muted">очк.</span></span><span>≈ ${x.kcal ?? kcalFor(x)} <span class="muted">ккал</span></span></div>`;
  }).join('') : '<div class="hint">Здесь появятся твои тренировки.</div>';
}

function exportHistory() {
  const data = JSON.stringify({ app: 'neonfit', version: 1, exported: new Date().toISOString(), history: loadHistory() }, null, 2);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = `neonfit-history-${new Date().toISOString().slice(0, 10)}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
async function importHistory(e) {
  const file = e.target.files?.[0]; e.target.value = '';
  if (!file) return;
  try {
    const data = JSON.parse(await file.text());
    const list = Array.isArray(data) ? data : data.history;
    if (!Array.isArray(list)) throw new Error('нет истории в файле');
    const merged = mergeHistory(loadHistory(), list);
    localStorage.setItem('neonfit.history', JSON.stringify(merged));
    updateProgress();
  } catch {
    $('#records').textContent = 'Не получилось прочитать файл. Нужен файл, сохранённый кнопкой «Сохранить историю в файл».';
  }
}
let clearArmed = false;
function clearHistory() {
  if (!clearArmed) { clearArmed = true; $('#btn-clear').textContent = 'Точно удалить всю историю?'; return; }
  clearArmed = false; $('#btn-clear').textContent = 'Очистить историю';
  localStorage.removeItem('neonfit.history');
  updateProgress();
}

// Персонаж: картинка рендерится из той же 3D-модели, что и в игре
const charImages = {};
const charImage = (kind) => (charImages[kind] ||= world.snapshotCharacter(kind));
function updateCharacterCard() {
  $('#char-name').textContent = CHARACTERS[settings.character].name;
  $('#char-img').src = charImage(settings.character);
}
function renderCharacterPick() {
  $('#char-pick').innerHTML = Object.keys(CHARACTERS).map((k) => `<button class="char-opt ${k === settings.character ? 'on' : ''}" data-char="${k}">
      <img src="${charImage(k)}" alt="${CHARACTERS[k].name}" /><b>${CHARACTERS[k].name}</b><small>${CHAR_DESC[k] || ''}</small></button>`).join('');
  document.querySelectorAll('#char-pick [data-char]').forEach((b) => {
    b.onclick = () => { settings.character = b.dataset.char; saveSettings(); menuGame = null; renderCharacterPick(); updateCharacterCard(); };
  });
}

// Персонаж игрока 1 — выбранный, игрока 2 — другой
function characterList() {
  const other = Object.keys(CHARACTERS).find((k) => k !== settings.character);
  return [settings.character, other];
}

function show(name) {
  state = name === 'menu' ? 'menu' : state;
  for (const s of ['menu', 'setup', 'pause', 'results']) $('#screen-' + s).classList.toggle('hidden', s !== name);
  $('#hud').classList.toggle('hidden', !['play', 'countdown', 'pause'].includes(state) && name !== null);
}

// ---------------------------- подготовка ----------------------------------
async function startSetup(again = false) {
  const n = settings.players;
  world.setPlayers(n, characterList());
  games = [];
  resultsSaved = false;
  if (settings.control === 'keyboard') { newGames(); beginCountdown(); return; }

  loading('Включаю камеру и загружаю распознавание движений…');
  try {
    if (!tracker) { const { PoseTracker } = await import('./pose.js'); tracker = new PoseTracker(video); }
    await tracker.startCamera();
    await tracker.load(n);
  } catch (e) {
    console.error(e);
    tracker?.stopCamera();
    loading(null);
    alertBox('Не получилось включить камеру. Проверь, что браузеру разрешён доступ к камере (Системные настройки → Конфиденциальность → Камера), и что игра открыта через start.command, а не двойным кликом по index.html. Пока можно играть клавиатурой.');
    return;
  }
  loading(null);
  if (!again) detectors.forEach((d) => d.reset());
  else detectors.forEach((d, i) => { if (i >= n) d.reset(); });
  $('#cal-p1').style.display = n > 1 ? '' : 'none';
  $('.setup-cam-wrap').classList.toggle('split', n > 1);
  $('#setup-title').textContent = n > 1 ? 'Подготовка: двое игроков' : 'Подготовка';
  state = 'setup';
  show('setup');
  newGames();
}

function newGames() {
  const seed = Math.floor(Math.random() * 1e9);
  games = [];
  for (let i = 0; i < settings.players; i++) {
    games.push(new RunnerGame({
      mode: settings.mode, durationSec: settings.duration, seed, // одинаковая трасса у обоих
      onEvent: (e) => onGameEvent(i, e),
    }));
  }
}

function beginCountdown(fresh = true) {
  if (!games.length) newGames();
  if (fresh) world.setPlayers(games.length, characterList()); // чистые трассы без объектов фонового забега
  state = 'countdown'; countdown = 3.99;
  show(null);
  $('#hud').classList.remove('hidden');
  $('#hud').classList.toggle('split', settings.players > 1);
  $('#preview').style.display = settings.control === 'camera' ? '' : 'none';
  sound.play('beep');
}

// ----------------------------- игровой цикл -------------------------------
function loop(now) {
  requestAnimationFrame(loop);
  // индикатор привязан к реальному состоянию потока камеры, а не к экрану игры
  $('#cam-indicator').classList.toggle('hidden', !(tracker && tracker.cameraActive));
  const dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  const n = settings.players;
  const cam = settings.control === 'camera' && tracker;

  if (cam && (state === 'setup' || state === 'countdown' || state === 'play' || state === 'pause')) {
    tracker.detect(now);
  }

  if (state === 'setup' && cam) {
    tracker.draw($('#setup-cam'), { split: n > 1, guides: true });
    let all = true; const msgs = [];
    for (let i = 0; i < n; i++) {
      const d = detectors[i];
      let p = 1;
      if (!d.calibrated) {
        d.aspect = tracker.aspect;
        p = d.calibrate(tracker.players[i], now);
        all = false;
        if (!tracker.players[i]) msgs.push(`${n > 1 ? `Игрок ${i + 1}: ` : ''}не вижу тебя целиком, отойди дальше`);
      }
      $(`#cal-p${i} .bar div`).style.width = p * 100 + '%';
      showCalPrompt(i, d, !!tracker.players[i]);
    }
    $('#setup-status').textContent = all ? 'Готово! Поехали' : msgs.join(' · ') || 'Повторяй движения по подсказкам на камере';
    if (all) beginCountdown();
  }

  if (state === 'countdown') {
    const before = Math.ceil(countdown);
    countdown -= dt;
    const after = Math.ceil(countdown);
    if (after !== before && after > 0) sound.play('beep');
    $('#center-msg').textContent = countdown > 0 ? String(Math.ceil(countdown)) : '';
    if (countdown <= 0) {
      state = 'play'; sound.play('go'); sound.startMusic();
      $('#center-msg').textContent = 'Беги!';
      setTimeout(() => { if (state === 'play') $('#center-msg').textContent = ''; }, 900);
    }
    if (cam) readMotion(now, false);
  }

  if (state === 'play') {
    if (cam) readMotion(now, true);
    for (const g of games) g.update(dt);
    // У двоих в «Классике» врезавшийся ждёт, пока второй тоже не закончит
    if (games.length && games.every((g) => g.over)) finish();
  }

  if (games.length && state !== 'menu' && state !== 'setup') {
    world.render(games, state === 'play' ? dt : 0, now / 1000);
    updateHud();
    if (cam) tracker.draw($('#preview'), { split: n > 1, laneGuides: detectors.slice(0, n).map((d) => d.laneGuide()) });
  } else if (state === 'menu' || state === 'setup') {
    // фоновый город в меню
    if (!menuGame) { world.setPlayers(1, characterList()); menuGame = new RunnerGame({ mode: 'training', durationSec: 1e9, seed: 7 }); }
    menuGame.update(dt * 0.25); // в меню город проплывает неторопливо
    menuGame.obstacles.length = 0; // фоновый забег в меню без препятствий
    world.render([menuGame], dt, now / 1000);
  }
}
let menuGame = null;

// Крупная подсказка поверх камеры: что показать на текущем шаге калибровки.
// Видна издалека, поэтому большой шрифт и стрелка.
const CAL_PROMPTS = {
  stand: { dir: null, text: 'Замри', sub: 'встань в центр рамки' },
  left: { dir: 'left', text: 'Шаг влево', sub: 'левую руку в сторону, потом обратно в центр' },
  right: { dir: 'right', text: 'Шаг вправо', sub: 'правую руку в сторону, потом обратно в центр' },
  jump: { dir: 'up', text: 'Подпрыгни', sub: 'как в игре' },
  squat: { dir: 'down', text: 'Присядь', sub: 'и встань' },
  done: { dir: null, text: 'Готово!', sub: '' },
};
function showCalPrompt(i, d, visible) {
  const el = $(`#cal-prompt-${i}`);
  let pr = CAL_PROMPTS[d.calStep] || CAL_PROMPTS.done;
  if (!visible && !d.calibrated) pr = { dir: null, text: 'Отойди дальше', sub: 'камера должна видеть тебя до колен' };
  const ok = d.calBetween || d.calibrated;
  if (ok) pr = { dir: null, text: d.calibrated ? 'Готово!' : 'Отлично!', sub: '' };
  el.classList.toggle('ok', ok);
  el.classList.toggle('no-arrow', !pr.dir);
  el.querySelector('.hint-rot').className = `hint-rot dir-${pr.dir || 'up'}`;
  el.querySelector('.cal-text').textContent = pr.text;
  el.querySelector('.cal-sub').textContent = pr.sub;
}

function readMotion(now, apply) {
  for (let i = 0; i < settings.players; i++) {
    detectors[i].aspect = tracker.aspect;
    const m = detectors[i].update(tracker.players[i], now);
    const g = games[i];
    if (!g) continue;
    if (m.pauseToggle) { if (state === 'play') pause('Пауза жестом (руки вверх)'); return; }
    if (!apply) continue;
    if (m.present) {
      lostSince[i] = null;
      g.setLane(m.lane + 1);
      if (m.jump) g.jump();
      if (m.squat) g.duck(0.15);
    } else {
      if (lostSince[i] === null) lostSince[i] = now;
      if (now - lostSince[i] > 2000 && !g.over) {
        lostSince[i] = null;
        pause(settings.players > 1 ? `Не вижу игрока ${i + 1}. Вернись в кадр.` : 'Не вижу тебя в кадре. Вернись на место.');
        return;
      }
    }
  }
}

function onGameEvent(i, e) {
  if (['coin', 'jump', 'hit', 'crash', 'lane', 'duck'].includes(e)) sound.play(e);
  const msgEl = $(`#hud-p${i} .hud-msg`);
  if (e === 'hit') flash(msgEl, '−10 звёзд');
  if (e === 'crash') flash(msgEl, 'Столкновение!', 5000);
}

function flash(el, text, ms = 1200) {
  el.textContent = text; clearTimeout(el._t);
  el._t = setTimeout(() => (el.textContent = ''), ms);
}

function updateHud() {
  const g0 = games[0];
  const training = settings.mode === 'training';
  const elapsed = Math.max(...games.map((g) => g.time));
  $('#timer').textContent = training ? `${fmtTime(elapsed)} / ${fmtTime(settings.duration)}` : fmtTime(elapsed);
  const ph = g0.phase;
  $('#phase').textContent = ph.nextIn != null && !g0.over ? `${ph.label} · ещё ${fmtTime(Math.ceil(ph.nextIn))}` : ph.label;
  games.forEach((g, i) => {
    const el = $(`#hud-p${i}`);
    el.querySelector('.hud-score').textContent = g.score.toLocaleString('ru-RU');
    el.querySelector('.hud-coins').textContent = g.coins;
    el.querySelector('.hud-kcal').textContent = kcalFor(g.stats());
    // вертикальная полоса: прогресс тренировки, в быстром забеге — скорость
    const progress = training ? g.time / settings.duration : g.phase.level;
    el.querySelector('.hud-progress-fill').style.height = Math.min(100, progress * 100) + '%';
    updateArrowHint(el.querySelector('.arrow-hint'), state === 'play' ? g.hint() : null);
    const msg = el.querySelector('.hud-msg');
    if (!msg._t) msg.textContent = g.over ? 'Финиш' : '';
  });
}

// Светящаяся стрелка перед препятствием: чем ближе препятствие, тем ярче и крупнее
const HINT_VIEW = {
  jump: { dir: 'up', label: 'прыжок' }, duck: { dir: 'down', label: 'присед' },
  left: { dir: 'left', label: 'влево' }, right: { dir: 'right', label: 'вправо' },
};
const HINT_HORIZON = 1.8; // секунд до препятствия, когда стрелка появляется
function updateArrowHint(el, h) {
  if (!h) { el.classList.remove('on'); return; }
  const v = HINT_VIEW[h.action];
  const near = 1 - Math.max(0, Math.min(1, h.timeTo / HINT_HORIZON));
  el.style.setProperty('--o', (0.55 + 0.45 * near).toFixed(2));
  el.style.setProperty('--s', (0.85 + 0.3 * near).toFixed(2));
  const rot = el.querySelector('.hint-rot');
  const cls = `hint-rot dir-${v.dir}`;
  if (rot.className !== cls) rot.className = cls;
  const lab = el.querySelector('.hint-label');
  if (lab.textContent !== v.label) lab.textContent = v.label;
  el.classList.add('on');
}

// Грубая оценка калорий: бег на месте ≈ 7–10 MET в зависимости от темпа программы
function kcalFor(s) {
  const met = 7 + 3 * Math.min(1, s.avgLevel ?? 0.5);
  return Math.round(met * settings.weight * (s.time / 3600));
}

// ------------------------- пауза / итоги ----------------------------------
function pause(reason) {
  if (state !== 'play' && state !== 'countdown') return;
  state = 'pause'; pauseReason = reason || '';
  $('#pause-reason').textContent = pauseReason;
  sound.stopMusic();
  show('pause'); $('#hud').classList.remove('hidden');
}
function resume() {
  if (state !== 'pause') return;
  $('#screen-pause').classList.add('hidden');
  beginCountdown(false);
}

function finish() {
  state = 'results'; sound.stopMusic(); sound.play('finish');
  tracker?.stopCamera();
  $('#hud').classList.add('hidden');
  const stats = games.map((g) => g.stats());
  for (const st of stats) st.kcal = kcalFor(st);
  const rows = [
    ['Очки', (s) => s.score], ['Звёзды', (s) => s.coins], ['Дистанция, м', (s) => s.dist],
    ['Время', (s) => fmtTime(s.time)], ['Прыжки', (s) => s.jumps], ['Приседания', (s) => s.ducks],
    ['Смены дорожки', (s) => s.laneChanges],
    ['Столкновения', (s) => s.hits], ['Калории (примерно)', (s) => '≈ ' + s.kcal + ' ккал'],
  ];
  const head = stats.length > 1 ? `<tr><th></th><th>Игрок 1</th><th>Игрок 2</th></tr>` : '';
  let html = `<table class="res">${head}${rows.map(([n, f]) => `<tr><th>${n}</th>${stats.map((s) => `<td>${f(s)}</td>`).join('')}</tr>`).join('')}</table>`;
  if (stats.length > 1) {
    const w = stats[0].score === stats[1].score ? 'Ничья!' : `Победа игрока ${stats[0].score > stats[1].score ? 1 : 2}!`;
    html = `<div class="winner">${w}</div>` + html;
  }
  const hist = loadHistory();
  const prevBest = Math.max(0, ...hist.filter((r) => r.mode === settings.mode).flatMap((r) => r.results.map((x) => x.score)));
  const top = Math.max(...stats.map((s) => s.score));
  if (top > prevBest && hist.length) html = `<div class="winner">Новый рекорд!</div>` + html;
  if (!resultsSaved) {
    hist.push({ date: new Date().toISOString(), mode: settings.mode, duration: settings.mode === 'training' ? settings.duration : null, players: stats.length, control: settings.control, results: stats });
    localStorage.setItem('neonfit.history', JSON.stringify(hist.slice(-200)));
    resultsSaved = true;
  }
  $('#res-title').textContent = settings.mode === 'training' ? 'Тренировка завершена' : 'Забег окончен';
  $('#res-body').innerHTML = html;
  show('results');
}

function toMenu() {
  tracker?.stopCamera();
  sound.stopMusic(); state = 'menu'; games = []; menuGame = null;
  $('#hud').classList.add('hidden');
  show('menu'); updateMenu();
}

// ------------------------------ клавиатура --------------------------------
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space') { e.preventDefault(); if (state === 'play') pause('Пауза'); else if (state === 'pause') resume(); return; }
  if (e.code === 'Escape') { if (sheetOpen()) closeSheet(); else if (state !== 'menu') toMenu(); return; }
  if (e.code === 'KeyC' && (state === 'play' || state === 'pause') && settings.control === 'camera') {
    detectors.forEach((d) => d.reset()); startSetup(true); return;
  }
  if (state !== 'play') return;
  const map = {
    ArrowLeft: [0, 'l'], ArrowRight: [0, 'r'], ArrowUp: [0, 'j'], ArrowDown: [0, 'd'],
    KeyA: [1, 'l'], KeyD: [1, 'r'], KeyW: [1, 'j'], KeyS: [1, 'd'],
  };
  const m = map[e.code]; if (!m) return;
  let [i, a] = m;
  if (settings.players === 1) i = 0;
  const g = games[i]; if (!g) return;
  e.preventDefault();
  if (a === 'l') g.moveLane(-1); else if (a === 'r') g.moveLane(1); else if (a === 'j') g.jump(); else g.duck(0.7);
});

// ------------------------------ утилиты -----------------------------------
function fmtTime(s) { s = Math.max(0, Math.floor(s)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
function loading(text) { $('#loading').classList.toggle('hidden', !text); if (text) $('#loading-text').textContent = text; }
function alertBox(text) {
  $('#menu-error').textContent = text;
  $('#menu-error').classList.remove('hidden');
  show('menu');
}
function loadSettings() {
  const d = { mode: 'training', duration: 300, players: 1, control: 'camera', character: 'guy', sens: 1, sound: true, weight: 65, weeklyGoal: 60, scene: 'city' };
  try { return { ...d, ...JSON.parse(localStorage.getItem('neonfit.settings') || '{}') }; } catch { return d; }
}
function saveSettings() { localStorage.setItem('neonfit.settings', JSON.stringify(settings)); }
function loadHistory() { try { return JSON.parse(localStorage.getItem('neonfit.history') || '[]'); } catch { return []; } }

initMenu();
show('menu');
requestAnimationFrame(loop);
window.__neonfit = { get state() { return state; }, games: () => games, settings };
