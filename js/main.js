import { World } from './world.js';
import { RunnerGame } from './game.js';
import { MotionDetector } from './motion.js';
import { Sound } from './audio.js';
import { CHARACTERS } from './characters.js';
import { loadModels } from './models.js';
import { dailyMinutes, weeklyMinutes, summary, mergeHistory } from './progress.js';
import { t, setLang, applyI18n, plural } from './i18n.js';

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
  training: { icon: 'i-dumbbell', thumb: 'thumb-2' },
  classic: { icon: 'i-bolt', thumb: 'thumb-1' },
};

// Выделить выбранные кнопки во всех группах data-key (их бывает несколько на одну настройку)
function syncChoices() {
  document.querySelectorAll('[data-key]').forEach((group) => {
    group.querySelectorAll('[data-val]').forEach((b) => b.classList.toggle('on', String(settings[group.dataset.key]) === b.dataset.val));
  });
}

function initMenu() {
  setLang(settings.lang);
  // Группы выбора: контейнер с data-key, внутри кнопки с data-val
  document.querySelectorAll('[data-key]').forEach((group) => {
    const key = group.dataset.key;
    group.querySelectorAll('[data-val]').forEach((b) => {
      b.onclick = () => {
        settings[key] = isNaN(+b.dataset.val) ? b.dataset.val : +b.dataset.val;
        if (key === 'lang') setLang(settings.lang);
        closeSwitches();
        saveSettings(); updateMenu();
      };
    });
  });
  // Переключатели вверху справа: открыть/закрыть список
  document.querySelectorAll('.switch-btn').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const sw = b.parentElement, open = !sw.classList.contains('open');
      closeSwitches(); sw.classList.toggle('open', open);
    };
  });
  document.addEventListener('click', closeSwitches);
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

  $('#btn-pause').onclick = () => pause(t('pause.title'));
  $('#sens').value = settings.sens; $('#sens-val').textContent = settings.sens.toFixed(1);
  $('#sens').oninput = (e) => {
    settings.sens = +e.target.value; $('#sens-val').textContent = settings.sens.toFixed(1);
    detectors.forEach((d) => d.setSensitivity(settings.sens)); saveSettings(); updateSummaries();
  };
  $('#sound').checked = settings.sound;
  $('#sound').onchange = (e) => { settings.sound = e.target.checked; sound.setEnabled(settings.sound); saveSettings(); updateSummaries(); };
  $('#weight').value = settings.weight;
  $('#weight').onchange = (e) => { settings.weight = +e.target.value || 65; saveSettings(); updateMenu(); };
  // «Играть» открывает окно «Перед стартом», «Старт» в нём запускает игру
  $('#btn-start').onclick = () => openSheet('start');
  $('#btn-go').onclick = () => { closeSheet(); $('#menu-error').classList.add('hidden'); startSetup(); };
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
  if (page === 'start') renderCharMini();
  if (page === 'progress') updateProgress();
  clearArmed = false; $('#btn-clear').textContent = t('progress.clear');
}
function closeSheet() { $('#sheet').classList.add('hidden'); }
function closeSwitches() { document.querySelectorAll('.switch.open').forEach((s) => s.classList.remove('open')); }
const sheetOpen = () => !$('#sheet').classList.contains('hidden');

function updateMenu() {
  // смена локации: пересобираем фоновый забег в меню
  if (world.sceneName !== settings.scene) { world.setScene(settings.scene); menuGame = null; }
  applyI18n();
  syncChoices();
  $('.tagline').textContent = t(settings.scene === 'nature' ? 'tagline.nature' : 'tagline.city');
  $('#switch-scene .switch-val').textContent = t(`scene.${settings.scene}.short`);
  $('#switch-lang .switch-val').textContent = settings.lang.toUpperCase();
  $('#group-duration').style.display = settings.mode === 'training' ? '' : 'none';
  $('#mode-hint').textContent = settings.mode === 'training'
    ? t(settings.duration <= 300 ? 'hint.training.short' : 'hint.training.long')
    : t('hint.classic');
  $('#loading-text').textContent = t('loading');
  updateSummaries();
  updateCharacterCard();
  renderCharMini();
  updateProgress();
}

// Короткие сводки на карточках главного экрана
function updateSummaries() {
  const m = MODE_INFO[settings.mode];
  const parts = [
    t(`scene.${settings.scene}.short`),
    settings.mode === 'training' ? t('min.n', { n: settings.duration / 60 }) : null,
    t(settings.players > 1 ? 'players.two.chip' : 'players.one.chip'),
    t(settings.control === 'camera' ? 'control.camera' : 'control.keyboard'),
  ].filter(Boolean);
  $('#sum-mode').innerHTML = `<span class="thumb ${m.thumb}"><svg class="ic"><use href="#${m.icon}"/></svg></span>
    <span><b>${t('mode.' + settings.mode)}</b><small>${t(`mode.${settings.mode}.short`)}</small></span>`;
  $('#sum-chips').innerHTML = parts.map((p) => `<span class="chip">${p}</span>`).join('');
  $('#sum-settings').innerHTML = [
    [t('sum.sens'), settings.sens.toFixed(1)],
    [t('sum.sound'), t(settings.sound ? 'on' : 'off')],
    [t('sum.weight'), `${settings.weight} ${t('kg')}`],
  ].map(([k, v]) => `<span>${k}</span><span>${v}</span>`).join('');
}

// Прогресс: сводка на карточке и подробный раздел
let chartRange = '7';
const num = (n) => n.toLocaleString(t('locale'));
function updateProgress() {
  const h = loadHistory();
  const s = summary(h, new Date(), (x) => x.kcal ?? kcalFor(x));
  const goal = settings.weeklyGoal;
  const wk = Math.round(s.weekMinutes);
  const pct = Math.min(100, (s.weekMinutes / goal) * 100);
  const WD = t('wd'), MIN = t('min');

  // карточка
  $('#sum-goal-text').textContent = t('progress.week', { wk, goal });
  $('#sum-streak').textContent = s.streak ? `🔥 ${s.streak} ${plural(s.streak, 'days')}` : '';
  $('#sum-goal-fill').style.width = pct + '%';
  const days = dailyMinutes(h, new Date(), 7);
  const maxD = Math.max(10, ...days.map((d) => d.mins));
  $('#week-chart').innerHTML = days.map((d) => `<div class="week-col" title="${Math.round(d.mins)} ${MIN}">
      <div class="week-bar ${d.mins ? '' : 'empty'}" style="height:${Math.max(4, (d.mins / maxD) * 100)}%"></div>
      <div class="week-day">${WD[d.date.getDay()]}</div></div>`).join('');

  // подробный раздел
  $('#goal-text').textContent = wk >= goal ? t('progress.goal.done', { wk }) : t('progress.week.long', { wk, goal });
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
  $('#big-chart').innerHTML = cols.map((c) => `<div class="col" title="${Math.round(c.mins)} ${MIN}">
      <div class="val">${c.mins && cols.length <= 8 ? Math.round(c.mins) : ''}</div>
      <div class="bar ${c.mins ? '' : 'empty'}" style="height:${Math.max(3, (c.mins / maxC) * 100)}%"></div>
      <div class="lbl">${c.lbl}</div></div>`).join('');
  $('#records').innerHTML = h.length
    ? t('progress.records', { t: num(s.records.training), c: num(s.records.classic), d: num(Math.round(s.records.dist)), s: s.records.coins })
    : t('progress.empty');
  const recent = h.slice(-15).reverse();
  const loc = t('locale');
  $('#hist-list').innerHTML = recent.length ? recent.map((r) => {
    const x = r.results[0], d = new Date(r.date);
    const when = d.toLocaleDateString(loc, { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
    return `<div class="hist-item"><span>${when}</span><span>${t('mode.' + r.mode)}${r.players > 1 ? ' · ' + t('players.two.chip') : ''}</span>
      <span>${fmtTime(x.time)}</span><span>${num(x.score)} <span class="muted">${t('progress.pts')}</span></span><span>≈ ${x.kcal ?? kcalFor(x)} <span class="muted">${t('kcal')}</span></span></div>`;
  }).join('') : `<div class="hint">${t('progress.emptyList')}</div>`;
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
    if (!Array.isArray(list)) throw new Error('no history in file');
    const merged = mergeHistory(loadHistory(), list);
    localStorage.setItem('neonfit.history', JSON.stringify(merged));
    updateProgress();
  } catch {
    $('#records').textContent = t('progress.importError');
  }
}
let clearArmed = false;
function clearHistory() {
  if (!clearArmed) { clearArmed = true; $('#btn-clear').textContent = t('progress.clear.confirm'); return; }
  clearArmed = false; $('#btn-clear').textContent = t('progress.clear');
  localStorage.removeItem('neonfit.history');
  updateProgress();
}

// Персонаж: картинка рендерится из той же 3D-модели, что и в игре
const charImages = {};
const charImage = (kind) => (charImages[kind] ||= world.snapshotCharacter(kind));
function updateCharacterCard() {
  $('#char-name').textContent = t('char.' + settings.character);
  $('#char-img').src = charImage(settings.character);
  $('#char-img').alt = t('char.' + settings.character);
}
function pickCharacter(k) {
  settings.character = k; saveSettings(); menuGame = null;
  renderCharacterPick(); renderCharMini(); updateCharacterCard();
}
function renderCharacterPick() {
  $('#char-pick').innerHTML = Object.keys(CHARACTERS).map((k) => `<button class="char-opt ${k === settings.character ? 'on' : ''}" data-char="${k}">
      <img src="${charImage(k)}" alt="${t('char.' + k)}" /><b>${t('char.' + k)}</b><small>${t(`char.${k}.desc`)}</small></button>`).join('');
  document.querySelectorAll('#char-pick [data-char]').forEach((b) => { b.onclick = () => pickCharacter(b.dataset.char); });
}
// Маленький выбор персонажа в окне «Перед стартом»
function renderCharMini() {
  $('#char-mini').innerHTML = Object.keys(CHARACTERS).map((k) => `<button class="char-mini-opt ${k === settings.character ? 'on' : ''}" data-char="${k}" title="${t('char.' + k)}">
      <img src="${charImage(k)}" alt="${t('char.' + k)}" /><span>${t('char.' + k)}</span></button>`).join('');
  document.querySelectorAll('#char-mini [data-char]').forEach((b) => { b.onclick = () => pickCharacter(b.dataset.char); });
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

  loading(t('loadingCam'));
  try {
    if (!tracker) { const { PoseTracker } = await import('./pose.js'); tracker = new PoseTracker(video); }
    await tracker.startCamera();
    await tracker.load(n);
  } catch (e) {
    console.error(e);
    tracker?.stopCamera();
    loading(null);
    alertBox(t('camError'));
    return;
  }
  loading(null);
  if (!again) detectors.forEach((d) => d.reset());
  else detectors.forEach((d, i) => { if (i >= n) d.reset(); });
  $('#cal-p1').style.display = n > 1 ? '' : 'none';
  $('.setup-cam-wrap').classList.toggle('split', n > 1);
  $('#setup-title').textContent = t(n > 1 ? 'setup.title2' : 'setup.title');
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
        if (!tracker.players[i]) msgs.push(`${n > 1 ? t('player.n', { n: i + 1 }) + ': ' : ''}${t('setup.notVisible')}`);
      }
      $(`#cal-p${i} .bar div`).style.width = p * 100 + '%';
      showCalPrompt(i, d, !!tracker.players[i]);
    }
    $('#setup-status').textContent = all ? t('setup.ready') : msgs.join(' · ') || t('setup.follow');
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
      $('#center-msg').textContent = t('go');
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
const CAL_DIRS = { stand: null, left: 'left', right: 'right', jump: 'up', squat: 'down', done: null };
function showCalPrompt(i, d, visible) {
  const el = $(`#cal-prompt-${i}`);
  const step = d.calStep in CAL_DIRS && d.calStep !== 'done' ? d.calStep : 'done';
  let pr = step === 'done' ? { dir: null, text: t('cal.done'), sub: '' } : { dir: CAL_DIRS[step], text: t('cal.' + step), sub: t(`cal.${step}.sub`) };
  if (!visible && !d.calibrated) pr = { dir: null, text: t('cal.far'), sub: t('cal.far.sub') };
  const ok = d.calBetween || d.calibrated;
  if (ok) pr = { dir: null, text: t(d.calibrated ? 'cal.done' : 'cal.good'), sub: '' };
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
    if (m.pauseToggle) { if (state === 'play') pause(t('pause.gesture')); return; }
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
        pause(settings.players > 1 ? t('pause.lostN', { n: i + 1 }) : t('pause.lost1'));
        return;
      }
    }
  }
}

function onGameEvent(i, e) {
  if (['coin', 'jump', 'hit', 'crash', 'lane', 'duck'].includes(e)) sound.play(e);
  const msgEl = $(`#hud-p${i} .hud-msg`);
  if (e === 'hit') flash(msgEl, t('hitMsg'));
  if (e === 'crash') flash(msgEl, t('crashMsg'), 5000);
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
  const label = t('phase.' + ph.label);
  $('#phase').textContent = ph.nextIn != null && !g0.over ? `${label} · ${t('left')} ${fmtTime(Math.ceil(ph.nextIn))}` : label;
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
    if (!msg._t) msg.textContent = g.over ? t('finish') : '';
  });
}

// Светящаяся стрелка перед препятствием: чем ближе препятствие, тем ярче и крупнее
const HINT_DIRS = { jump: 'up', duck: 'down', left: 'left', right: 'right' };
const HINT_HORIZON = 1.8; // секунд до препятствия, когда стрелка появляется
function updateArrowHint(el, h) {
  if (!h) { el.classList.remove('on'); return; }
  const v = { dir: HINT_DIRS[h.action], label: t('hint.' + h.action) };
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
    ['res.score', (s) => num(s.score)], ['res.stars', (s) => s.coins], ['res.dist', (s) => num(s.dist)],
    ['res.time', (s) => fmtTime(s.time)], ['res.jumps', (s) => s.jumps], ['res.ducks', (s) => s.ducks],
    ['res.lanes', (s) => s.laneChanges],
    ['res.hits', (s) => s.hits], ['res.kcal', (s) => `≈ ${s.kcal} ${t('kcal')}`],
  ].map(([k, f]) => [t(k), f]);
  const head = stats.length > 1 ? `<tr><th></th><th>${t('player1')}</th><th>${t('player2')}</th></tr>` : '';
  let html = `<table class="res">${head}${rows.map(([n, f]) => `<tr><th>${n}</th>${stats.map((s) => `<td>${f(s)}</td>`).join('')}</tr>`).join('')}</table>`;
  if (stats.length > 1) {
    const w = stats[0].score === stats[1].score ? t('res.draw') : t('res.win', { n: stats[0].score > stats[1].score ? 1 : 2 });
    html = `<div class="winner">${w}</div>` + html;
  }
  const hist = loadHistory();
  const prevBest = Math.max(0, ...hist.filter((r) => r.mode === settings.mode).flatMap((r) => r.results.map((x) => x.score)));
  const top = Math.max(...stats.map((s) => s.score));
  if (top > prevBest && hist.length) html = `<div class="winner">${t('res.record')}</div>` + html;
  if (!resultsSaved) {
    hist.push({ date: new Date().toISOString(), mode: settings.mode, duration: settings.mode === 'training' ? settings.duration : null, players: stats.length, control: settings.control, results: stats });
    localStorage.setItem('neonfit.history', JSON.stringify(hist.slice(-200)));
    resultsSaved = true;
  }
  $('#res-title').textContent = t(settings.mode === 'training' ? 'res.training' : 'res.classic');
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
  if (e.code === 'Space') { e.preventDefault(); if (state === 'play') pause(t('pause.title')); else if (state === 'pause') resume(); return; }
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
  const d = { mode: 'training', duration: 300, players: 1, control: 'camera', character: 'guy', sens: 1, sound: true, weight: 65, weeklyGoal: 60, scene: 'city', lang: defaultLang() };
  let s;
  try { s = { ...d, ...JSON.parse(localStorage.getItem('neonfit.settings') || '{}') }; } catch { s = d; }
  if (![120, 180, 300, 600, 900].includes(s.duration)) s.duration = 300; // 20 минут больше нет
  if (!['ru', 'en'].includes(s.lang)) s.lang = d.lang;
  return s;
}
// Язык по умолчанию — язык браузера (русский или английский)
function defaultLang() { return (navigator.language || 'ru').toLowerCase().startsWith('ru') ? 'ru' : 'en'; }
function saveSettings() { localStorage.setItem('neonfit.settings', JSON.stringify(settings)); }
function loadHistory() { try { return JSON.parse(localStorage.getItem('neonfit.history') || '[]'); } catch { return []; } }

initMenu();
show('menu');
requestAnimationFrame(loop);
// 3D-модели грузятся в фоне; пока их нет, видны процедурные фигуры
loadModels().then(() => {
  for (const k of Object.keys(charImages)) delete charImages[k];
  if (state === 'menu') { menuGame = null; updateMenu(); }
}).catch(() => {});
window.__neonfit = { get state() { return state; }, games: () => games, settings };
