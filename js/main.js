// MoveVerse: платформа с тремя фитнес-играми, которыми управляешь телом.
// NeonFit — забег, BoxBeat — бокс под музыку, PoseFlow — стена с силуэтом.
// Здесь меню и страницы игр, подготовка камеры, игровой цикл, HUD и итоги.

import { World, Track } from './world.js';
import { RunnerGame } from './game.js';
import { BoxingGame, BOX_LEVELS } from './boxing.js';
import { PoseGame, POSES, SAMPLE_POSES, poseSkeleton } from './poseflow.js';
import { BoxView, WallView } from './arena.js';
import { MotionDetector } from './motion.js';
import { ArenaDetector } from './gestures.js';
import { Sound } from './audio.js';
import { CHARACTERS } from './characters.js';
import { loadModels } from './models.js';
import { dailyMinutes, weeklyMinutes, summary, mergeHistory } from './progress.js';
import { t, setLang, applyI18n, plural } from './i18n.js';

const $ = (s) => document.querySelector(s);
const DURATIONS = [120, 180, 300, 600, 900];
const POSE_KEYS = Object.keys(POSES); // клавиши 1–9 по порядку
const world = new World($('#stage'));
const video = $('#video');
let tracker = null; // PoseTracker, грузится только для управления камерой

let state = 'menu';
let page = 'home'; // 'home' | 'game'
let games = [];
let detectors = [];
let countdown = 0, lastT = performance.now(), lostSince = [null, null], pauseReason = '';
let resultsSaved = false;
let demo = null; // фоновая демо-игра для превью на странице игры


// ------------------------------- игры ---------------------------------------
// Всё, чем игры отличаются друг от друга, собрано здесь.
const GAMES = {
  run: {
    icon: 'i-run', View: Track, thumb: 'thumb-1',
    benefits: ['i-bolt', 'i-target', 'i-run'],
    create: (o) => new RunnerGame({ mode: o.mode, durationSec: o.duration, seed: o.seed, onEvent: o.onEvent }),
    detector: () => new MotionDetector(settings.sens),
    demo: () => new RunnerGame({ mode: 'training', durationSec: 1e9, seed: 7 }),
    demoStep: (g) => { g.obstacles.length = 0; },
    demoSpeed: 0.25,
    apply(g, m) {
      g.setLane(m.lane + 1);
      if (m.jump) g.jump();
      if (m.squat) g.duck(0.15);
    },
    keys: {
      ArrowLeft: [0, (g) => g.moveLane(-1)], ArrowRight: [0, (g) => g.moveLane(1)], ArrowUp: [0, (g) => g.jump()], ArrowDown: [0, (g) => g.duck(0.7)],
      KeyA: [1, (g) => g.moveLane(-1)], KeyD: [1, (g) => g.moveLane(1)], KeyW: [1, (g) => g.jump()], KeyS: [1, (g) => g.duck(0.7)],
    },
    music: () => ['run', 124],
    met: (s) => 7 + 3 * Math.min(1, s.avgLevel ?? 0.5),
    controls: () => [['ico-jump', 'i-up', 'ctrl.jump'], ['ico-duck', 'i-down', 'ctrl.squat'], ['ico-L', 'i-side', 'ctrl.side'], ['ico-pose', 'i-hands', 'ctrl.pause']],
  },
  box: {
    icon: 'i-glove', View: BoxView, thumb: 'thumb-2',
    benefits: ['i-bolt', 'i-music', 'i-flame'],
    create: (o) => new BoxingGame({ mode: o.mode, durationSec: o.duration, level: settings.level, seed: o.seed, onEvent: o.onEvent }),
    detector: () => new ArenaDetector(settings.sens),
    demo: () => new BoxingGame({ mode: 'training', durationSec: 1e9, level: 'medium', seed: 4 }),
    demoStep: autoBox,
    demoSpeed: 1,
    apply(g, m) {
      if (m.punchL) g.punch('L');
      if (m.punchR) g.punch('R');
      g.setSquat(m.squat);
      if (m.jump) g.jump(0.6);
    },
    keys: {
      ArrowLeft: [0, (g) => g.punch('L')], ArrowRight: [0, (g) => g.punch('R')], ArrowDown: [0, (g) => g.duck(0.6)], ArrowUp: [0, (g) => g.jump(0.6)],
      KeyA: [1, (g) => g.punch('L')], KeyD: [1, (g) => g.punch('R')], KeyS: [1, (g) => g.duck(0.6)], KeyW: [1, (g) => g.jump(0.6)],
    },
    music: () => [settings.track, BOX_LEVELS[settings.level].bpm],
    met: (s) => 6.5 + 2.5 * Math.min(1, s.avgLevel ?? 0.6),
    controls: () => [['ico-L', 'i-glove', 'ctrl.punchL'], ['ico-R', 'i-glove', 'ctrl.punchR'], ['ico-duck', 'i-down', 'ctrl.dodge'], ['ico-jump', 'i-up', 'ctrl.hop']],
    syncClock: true,
  },
  pose: {
    icon: 'i-star-pose', View: WallView, thumb: 'thumb-3',
    benefits: ['i-bolt', 'i-leaf', 'i-heart'],
    create: (o) => new PoseGame({ mode: o.mode, durationSec: o.duration, level: settings.level, seed: o.seed, sens: settings.sens, onEvent: o.onEvent }),
    detector: () => new ArenaDetector(settings.sens, { needLegs: true }),
    demo: () => new PoseGame({ mode: 'training', durationSec: 1e9, level: 'easy', seed: 8 }),
    demoStep: autoPose,
    demoSpeed: 1,
    apply(g, m) { g.setPose(m.pose); },
    keys: Object.fromEntries(POSE_KEYS.map((id, i) => [`Digit${i + 1}`, [0, (g) => g.keyPoseOn(id)]])),
    music: () => ['sunset', 100],
    met: (s) => 4 + 2 * Math.min(1, s.avgLevel ?? 0.6),
    controls: null, // вместо управления — примеры поз
  },
};
const G = () => GAMES[settings.game];
const settings = loadSettings();
const sound = new Sound();
sound.enabled = settings.sound;

// Автопилоты для превью: бьют все мишени и принимают все позы
function autoBox(g) {
  for (const tg of g.targets) {
    if (tg.result || tg.t - g.time > 0.03) continue;
    if (tg.kind === 'L' || tg.kind === 'R') g.punch(tg.kind);
    else if (tg.kind === 'duck') g.duck(0.5); else g.jump(0.55);
  }
}
function autoPose(g) {
  const w = g.nextWall();
  if (w && w.t - g.time < 1.4 && g.keyPose !== w.pose) g.keyPoseOn(w.pose, 2);
}

// ------------------------------- меню -------------------------------------
function syncChoices() {
  document.querySelectorAll('[data-key]').forEach((group) => {
    const key = group.dataset.key;
    const val = key === 'duo' ? (settings.players > 1 ? '2' : '') : String(settings[key]);
    group.querySelectorAll('[data-val]').forEach((b) => b.classList.toggle('on', val === b.dataset.val));
  });
}

// Один обработчик на все группы выбора (data-key), включая нарисованные из кода
function onChoice(e) {
  const b = e.target.closest('[data-val]');
  const group = b?.closest('[data-key]');
  if (!b || !group) return;
  const key = group.dataset.key, v = b.dataset.val;
  if (key === 'duo') { settings.players = settings.players > 1 ? 1 : 2; }
  else settings[key] = isNaN(+v) ? v : +v;
  if (key === 'lang') setLang(settings.lang);
  if (key === 'game') { page = 'game'; demo = null; }
  if (key === 'character' || key === 'scene' || key === 'game') demo = null;
  closeSwitches();
  saveSettings(); updateMenu();
}

function initMenu() {
  setLang(settings.lang);
  document.addEventListener('click', (e) => {
    if (e.target.closest('[data-key] [data-val]')) onChoice(e);
    else if (!e.target.closest('.switch')) closeSwitches();
  });
  document.querySelectorAll('.switch-btn').forEach((b) => {
    b.onclick = (e) => {
      e.stopPropagation();
      const sw = b.parentElement, open = !sw.classList.contains('open');
      closeSwitches(); sw.classList.toggle('open', open);
    };
  });
  document.querySelectorAll('[data-nav]').forEach((b) => {
    b.onclick = () => {
      const n = b.dataset.nav;
      if (n === 'home' || n === 'games') { page = n === 'home' ? 'home' : 'game'; demo = null; updateMenu(); }
      else openSheet(n);
    };
  });
  document.querySelectorAll('[data-open]').forEach((b) => { b.onclick = () => openSheet(b.dataset.open); });
  $('#sheet-close').onclick = closeSheet;
  $('#sheet').onclick = (e) => { if (e.target.id === 'sheet') closeSheet(); };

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

function openSheet(p) {
  document.querySelectorAll('.sheet-page').forEach((x) => x.classList.toggle('on', x.dataset.page === p));
  $('#sheet').classList.remove('hidden');
  if (p === 'character') renderCharacterPick();
  if (p === 'start') renderStart();
  if (p === 'progress') updateProgress();
  clearArmed = false; $('#btn-clear').textContent = t('progress.clear');
  document.querySelectorAll('[data-nav]').forEach((b) => b.classList.toggle('on', b.dataset.nav === p));
}
function closeSheet() { $('#sheet').classList.add('hidden'); syncNav(); }
function closeSwitches() { document.querySelectorAll('.switch.open').forEach((s) => s.classList.remove('open')); }
const sheetOpen = () => !$('#sheet').classList.contains('hidden');
function syncNav() {
  document.querySelectorAll('[data-nav]').forEach((b) => b.classList.toggle('on', b.dataset.nav === (page === 'home' ? 'home' : 'games')));
}

function updateMenu() {
  if (world.sceneName !== settings.scene) { world.setScene(settings.scene); demo = null; thumbs = {}; }
  document.body.classList.toggle('theme-sunrise', settings.scene === 'nature');
  applyI18n();
  $('#switch-scene .switch-val').textContent = t(`scene.${settings.scene}.short`);
  $('#switch-lang .switch-val').textContent = settings.lang.toUpperCase();
  $('#loading-text').textContent = t('loading');
  $('#page-home').classList.toggle('hidden', page !== 'home');
  $('#page-game').classList.toggle('hidden', page !== 'game');
  syncNav();
  const name = t('game.' + settings.game);
  $('#crumbs').innerHTML = page === 'home' ? `<b>${t('nav.home')}</b>`
    : `<button data-nav-crumb>${t('nav.games')}</button><svg class="ic"><use href="#i-right"/></svg><b>${name}</b>`;
  const crumb = $('#crumbs [data-nav-crumb]');
  if (crumb) crumb.onclick = () => { page = 'home'; updateMenu(); };
  if (page === 'home') renderHome(); else renderGamePage();
  updateSummaries();
  updateProgress();
  syncChoices();
}

// ---- главная: три карточки игр ----
let thumbs = {};
function renderHome() {
  $('#game-cards').innerHTML = Object.keys(GAMES).map((id) => `<button class="game-card" data-key="game" data-val-wrap>
      <span class="gc-img" style="${thumbs[id] ? `background-image:url(${thumbs[id]})` : ''}" data-val="${id}"></span>
      <span class="gc-body" data-val="${id}">
        <span class="gc-title"><svg><use href="#${GAMES[id].icon}"/></svg>${t('game.' + id)}</span>
        <span class="gc-sub">${t(`game.${id}.desc`)}</span>
        <span class="chips">${[1, 2, 3].map((k) => `<span class="chip">${t(`game.${id}.b${k}`)}</span>`).join('')}</span>
      </span></button>`).join('');
  if (Object.keys(thumbs).length < 3) setTimeout(makeThumbs, 50);
}
// Картинки для карточек: рендер каждой сцены с демо-игрой
function makeThumbs() {
  if (state !== 'menu' || Object.keys(thumbs).length === 3) return;
  for (const id of Object.keys(GAMES)) {
    if (thumbs[id]) continue;
    const g = GAMES[id], game = g.demo();
    world.characters = characterList();
    thumbs[id] = world.snapshotView(g.View, game, g.demoStep, { seconds: id === 'run' ? 2 : 4.6 });
  }
  if (page === 'home') document.querySelectorAll('.game-card .gc-img').forEach((el) => { el.style.backgroundImage = `url(${thumbs[el.dataset.val]})`; });
}

// ---- страница игры ----
function renderGamePage() {
  const id = settings.game, g = G();
  $('#g-icon').setAttribute('href', '#' + g.icon);
  $('#g-name').textContent = t('game.' + id);
  $('#g-desc').textContent = t(`game.${id}.desc`);
  $('#g-benefits').innerHTML = [1, 2, 3].map((k, i) => `<li><svg class="ic"><use href="#${g.benefits[i]}"/></svg>${t(`game.${id}.b${k}`)}</li>`).join('');
  // режимы
  $('#g-modes').innerHTML = modeItems(true);
  // персонаж
  $('#char-img').src = charImage(settings.character);
  $('#char-img').alt = t('char.' + settings.character);
  // настройки тренировки
  $('#g-train').innerHTML = trainControls();
  // управление или примеры поз
  $('#ctrl-title').textContent = t(id === 'pose' ? 'card.poses' : 'card.controls');
  $('#g-ctrl').innerHTML = id === 'pose'
    ? SAMPLE_POSES.map((p) => `<div class="ctrl-item"><span class="ico ico-pose">${poseIcon(p)}</span>${t('pose.' + p)}</div>`).join('')
    : g.controls().map(([cls, ic, key]) => `<div class="ctrl-item"><span class="ico ${cls}">${ctrlIcon(ic)}</span>${t(key)}</div>`).join('');
  // прогресс и достижения этой игры
  renderGameProgress();
}

const modeTitle = (m) => t(settings.game === 'run' ? `mode.${m}` : `${settings.game}.mode.${m}`);
const modeDesc = (m) => t(settings.game === 'run' ? `mode.${m}.desc` : `${settings.game}.mode.${m}.desc`);
function modeItems(withDuo) {
  const items = ['training', 'classic'].map((m, i) => `<div class="mode-item-wrap" data-key="mode"><button class="mode-item ${settings.mode === m ? 'on' : ''}" data-val="${m}">
      <span class="thumb thumb-${i + 1}"><svg class="ic"><use href="#${m === 'training' ? 'i-dumbbell' : 'i-bolt'}"/></svg></span>
      <span><b>${modeTitle(m)}</b><small>${modeDesc(m)}</small></span><svg class="chk"><use href="#i-check"/></svg></button></div>`);
  if (withDuo) items.push(`<div class="mode-item-wrap" data-key="duo"><button class="mode-item ${settings.players > 1 ? 'on' : ''}" data-val="2">
      <span class="thumb thumb-3"><svg class="ic"><use href="#i-duo"/></svg></span>
      <span><b>${t('mode.duo')}</b><small>${t('mode.duo.desc')}</small></span><svg class="chk"><use href="#i-check"/></svg></button></div>`);
  return items.join('');
}

function trainControls() {
  const rows = [];
  if (settings.game !== 'run') {
    rows.push(`<div class="train-row col"><span class="row-label">${t('train.level')}</span>
      <div class="seg wide" data-key="level">${['easy', 'medium', 'hard'].map((l) => `<button data-val="${l}">${t('level.' + l)}</button>`).join('')}</div></div>`);
  }
  if (settings.mode === 'training') {
    rows.push(`<div class="train-row col"><span class="row-label"><svg class="ic"><use href="#i-clock"/></svg>${t('train.duration')}</span>
      <div class="seg wide" data-key="duration">${DURATIONS.map((d) => `<button data-val="${d}">${d / 60}</button>`).join('')}</div></div>`);
  }
  if (settings.game === 'box') {
    rows.push(`<div class="train-row col"><span class="row-label"><svg class="ic"><use href="#i-music"/></svg>${t('train.music')}</span>
      <div class="seg wide" data-key="track">${['sunset', 'power', 'flow'].map((k) => `<button data-val="${k}">${t('track.' + k)}</button>`).join('')}</div></div>`);
  }
  return rows.join('');
}

function ctrlIcon(name) {
  const p = {
    'i-up': '<path d="M6 14l6-6 6 6M6 19l6-6 6 6" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    'i-down': '<path d="M6 5l6 6 6-6M6 10l6 6 6-6" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    'i-side': '<path d="M9 6l-5 6 5 6M15 6l5 6-5 6" stroke="currentColor" stroke-width="2.2" fill="none" stroke-linecap="round" stroke-linejoin="round"/>',
    'i-hands': '<path d="M7 20v-7l-2-8M17 20v-7l2-8M7 13h10" stroke="currentColor" stroke-width="2" fill="none" stroke-linecap="round"/><circle cx="12" cy="8" r="2" fill="currentColor"/>',
  }[name];
  return p ? `<svg viewBox="0 0 24 24">${p}</svg>` : `<svg><use href="#${name}"/></svg>`;
}

// Маленькая фигурка позы из её силуэта
function poseIcon(id, cls = 'pose-ico') {
  const { pts, bones, headR } = poseSkeleton(id);
  const P = (k) => [pts[k][0], 3.1 - pts[k][1]];
  const lines = bones.filter(([a, b]) => !(a === 'lSh' && b === 'rSh') && !(a === 'lHip' && b === 'rHip'))
    .map(([a, b]) => `<line x1="${P(a)[0].toFixed(2)}" y1="${P(a)[1].toFixed(2)}" x2="${P(b)[0].toFixed(2)}" y2="${P(b)[1].toFixed(2)}"/>`).join('');
  const [hx, hy] = P('head');
  return `<svg class="${cls}" viewBox="-1.6 -0.2 3.2 3.4">${lines}<circle cx="${hx.toFixed(2)}" cy="${hy.toFixed(2)}" r="${headR.toFixed(2)}"/></svg>`;
}

// Прогресс и достижения на странице игры
function renderGameProgress() {
  const id = settings.game;
  const h = loadHistory().filter((r) => (r.game || 'run') === id);
  const kcal = h.reduce((a, r) => a + (r.results[0].kcal ?? kcalFor(r.results[0], r.game)), 0);
  const mins = h.reduce((a, r) => a + (r.results[0].time || 0) / 60, 0);
  const pts = h.reduce((a, r) => a + (r.results[0].score || 0), 0);
  const goal = Math.max(500, Math.ceil((kcal + 1) / 1000) * 1000);
  const C = 2 * Math.PI * 52, frac = Math.min(1, kcal / goal);
  $('#g-prog').innerHTML = `<div class="ring"><svg viewBox="0 0 120 120">
      <circle cx="60" cy="60" r="52" stroke="rgba(var(--tint),0.18)" stroke-width="10" fill="none"/>
      ${frac > 0 ? `<circle cx="60" cy="60" r="52" stroke="url(#g-ring)" stroke-width="10" fill="none" stroke-linecap="round" stroke-dasharray="${(C * frac).toFixed(1)} ${C.toFixed(1)}"/>` : ''}
      <defs><linearGradient id="g-ring" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#ffd39a"/><stop offset="1" stop-color="#f08a7a"/></linearGradient></defs></svg>
      <div class="ring-val"><b>${num(Math.round(kcal))}</b><small>${t('prog.kcal')}</small></div></div>
    <div class="prog-list">
      <span><svg class="ic"><use href="#i-cal"/></svg>${h.length} ${t('prog.count')}</span>
      <span><svg class="ic"><use href="#i-clock"/></svg>${Math.round(mins)} ${t('prog.min')}</span>
      <span><svg class="ic gold"><use href="#i-sparkle"/></svg>${num(pts)} ${t('prog.pts')}</span>
    </div>`;
  const best = (f) => Math.max(0, ...h.map((r) => f(r) || 0));
  const ach = [['ach.ten', 'i-cal', h.length >= 10, `${Math.min(h.length, 10)}/10`]];
  if (id === 'run') {
    const km = h.reduce((a, r) => a + (r.results[0].dist || 0), 0) / 1000;
    ach.push(['ach.stars100', 'i-sparkle', best((r) => r.results[0].coins) >= 100, `${best((r) => r.results[0].coins)}/100`]);
    ach.push(['ach.km5', 'i-run', km >= 5, `${km.toFixed(1)}/5`]);
  } else if (id === 'box') {
    const tracks = new Set(h.map((r) => r.track).filter(Boolean)).size;
    ach.push(['ach.combo20', 'i-bolt', best((r) => r.results[0].maxCombo) >= 20, `${best((r) => r.results[0].maxCombo)}/20`]);
    ach.push(['ach.tracks', 'i-music', tracks >= 3, `${tracks}/3`]);
  } else {
    ach.push(['ach.combo10', 'i-bolt', best((r) => r.results[0].maxCombo) >= 10, `${best((r) => r.results[0].maxCombo)}/10`]);
    ach.push(['ach.hard', 'i-star-pose', h.some((r) => r.level === 'hard'), '']);
  }
  $('#g-ach').innerHTML = ach.map(([k, ic, done, prog]) => `<div class="ach-item ${done ? '' : 'locked'}">
      <span class="medal"><svg><use href="#${ic}"/></svg></span>${t(k)}${!done && prog ? `<small>${prog}</small>` : ''}</div>`).join('');
}

// ---- окно «Перед стартом» ----
function renderStart() {
  $('#start-game').textContent = t('game.' + settings.game);
  $('#start-modes').innerHTML = modeItems(false);
  $('#start-train').innerHTML = trainControls();
  renderCharMini();
  updateSummaries();
  syncChoices();
}

// Сводки: подсказка к режиму и карточка настроек
function updateSummaries() {
  const id = settings.game;
  $('#mode-hint').textContent = id === 'run'
    ? (settings.mode === 'training' ? t(settings.duration <= 300 ? 'hint.training.short' : 'hint.training.long') : t('hint.classic'))
    : t(settings.mode === 'training' ? `hint.${id}` : `hint.${id}.classic`);
  $('#sum-settings').innerHTML = [
    [t('sum.sens'), settings.sens.toFixed(1)],
    [t('sum.sound'), t(settings.sound ? 'on' : 'off')],
    [t('sum.weight'), `${settings.weight} ${t('kg')}`],
  ].map(([k, v]) => `<span>${k}</span><span>${v}</span>`).join('');
}

// Прогресс: сводка на главной и подробный раздел
let chartRange = '7';
const num = (n) => n.toLocaleString(t('locale'));
function updateProgress() {
  const h = loadHistory();
  const s = summary(h, new Date(), (x) => x.kcal ?? kcalFor(x));
  const goal = settings.weeklyGoal;
  const wk = Math.round(s.weekMinutes);
  const pct = Math.min(100, (s.weekMinutes / goal) * 100);
  const WD = t('wd'), MIN = t('min');

  $('#sum-goal-text').textContent = t('progress.week', { wk, goal });
  $('#sum-streak').textContent = s.streak ? `🔥 ${s.streak} ${plural(s.streak, 'days')}` : '';
  $('#sum-goal-fill').style.width = pct + '%';
  const days = dailyMinutes(h, new Date(), 7);
  const maxD = Math.max(10, ...days.map((d) => d.mins));
  $('#week-chart').innerHTML = days.map((d) => `<div class="week-col" title="${Math.round(d.mins)} ${MIN}">
      <div class="week-bar ${d.mins ? '' : 'empty'}" style="height:${Math.max(4, (d.mins / maxD) * 100)}%"></div>
      <div class="week-day">${WD[d.date.getDay()]}</div></div>`).join('');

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
  const runs = h.filter((r) => (r.game || 'run') === 'run');
  const best = (list, f) => Math.max(0, ...list.map((r) => f(r.results[0]) || 0));
  $('#records').innerHTML = h.length
    ? `${t('progress.records', { t: num(best(runs.filter((r) => r.mode === 'training'), (x) => x.score)), c: num(best(runs.filter((r) => r.mode === 'classic'), (x) => x.score)), d: num(Math.round(s.records.dist)), s: s.records.coins })}
       · BoxBeat <b>${num(best(h.filter((r) => r.game === 'box'), (x) => x.score))}</b> · PoseFlow <b>${num(best(h.filter((r) => r.game === 'pose'), (x) => x.score))}</b>`
    : t('progress.empty');
  const recent = h.slice(-15).reverse();
  const loc = t('locale');
  $('#hist-list').innerHTML = recent.length ? recent.map((r) => {
    const x = r.results[0], d = new Date(r.date), gid = r.game || 'run';
    const when = d.toLocaleDateString(loc, { day: 'numeric', month: 'short' }) + ', ' + d.toLocaleTimeString(loc, { hour: '2-digit', minute: '2-digit' });
    const mode = gid === 'run' ? t('mode.' + r.mode) : t(`${gid}.mode.${r.mode}`);
    return `<div class="hist-item"><span>${when}</span><span>${t('game.' + gid)} · ${mode}${r.players > 1 ? ' · ' + t('players.two.chip') : ''}</span>
      <span>${fmtTime(x.time)}</span><span>${num(x.score)} <span class="muted">${t('progress.pts')}</span></span><span>≈ ${x.kcal ?? kcalFor(x, gid)} <span class="muted">${t('kcal')}</span></span></div>`;
  }).join('') : `<div class="hint">${t('progress.emptyList')}</div>`;
  if (page === 'game' && state === 'menu') renderGameProgress();
}

function exportHistory() {
  const data = JSON.stringify({ app: 'moveverse', version: 2, exported: new Date().toISOString(), history: loadHistory() }, null, 2);
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data], { type: 'application/json' }));
  a.download = `moveverse-history-${new Date().toISOString().slice(0, 10)}.json`;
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
    localStorage.setItem('neonfit.history', JSON.stringify(mergeHistory(loadHistory(), list)));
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
function pickCharacter(k) {
  settings.character = k; saveSettings(); demo = null; thumbs = {};
  renderCharacterPick(); renderCharMini(); updateMenu();
}
function renderCharacterPick() {
  $('#char-pick').innerHTML = Object.keys(CHARACTERS).map((k) => `<button class="char-opt ${k === settings.character ? 'on' : ''}" data-char="${k}">
      <img src="${charImage(k)}" alt="${t('char.' + k)}" /><b>${t('char.' + k)}</b><small>${t(`char.${k}.desc`)}</small></button>`).join('');
  document.querySelectorAll('#char-pick [data-char]').forEach((b) => { b.onclick = () => pickCharacter(b.dataset.char); });
}
function renderCharMini() {
  $('#char-mini').innerHTML = Object.keys(CHARACTERS).map((k) => `<button class="char-mini-opt ${k === settings.character ? 'on' : ''}" data-char="${k}" title="${t('char.' + k)}">
      <img src="${charImage(k)}" alt="${t('char.' + k)}" /><span>${t('char.' + k)}</span></button>`).join('');
  document.querySelectorAll('#char-mini [data-char]').forEach((b) => { b.onclick = () => pickCharacter(b.dataset.char); });
}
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
  demo = null;
  state = 'loading'; // пока включается камера, превью в меню не рисуется
  world.setViewRect(null); $('#stage').classList.remove('in-preview', 'hidden');
  world.setPlayers(n, characterList(), G().View);
  games = [];
  resultsSaved = false;
  // детекторы свои у каждой игры; при «Ещё раз» в той же игре калибровка сохраняется
  if (!again || detectors.game !== settings.game) { detectors = [G().detector(), G().detector()]; detectors.game = settings.game; }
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
  $('#setup-title').textContent = `${t('game.' + settings.game)} · ${t(n > 1 ? 'setup.title2' : 'setup.title')}`;
  const steps = settings.game === 'run' ? ['setup.s1', 'setup.s2', 'setup.s3', 'setup.s4', 'setup.s5']
    : ['setup.arena.s1', `setup.${settings.game}.s2`, 'setup.arena.s3', `setup.${settings.game}.s4`];
  $('#setup-steps').innerHTML = steps.map((k) => `<li>${t(k)}</li>`).join('');
  state = 'setup';
  show('setup');
  newGames();
}

function newGames() {
  const seed = Math.floor(Math.random() * 1e9);
  games = [];
  for (let i = 0; i < settings.players; i++) {
    games.push(G().create({ mode: settings.mode, duration: settings.duration, seed, onEvent: (e, x) => onGameEvent(i, e, x) }));
  }
}

function beginCountdown(fresh = true) {
  if (!games.length) newGames();
  if (fresh) world.setPlayers(games.length, characterList(), G().View);
  state = 'countdown'; countdown = 3.99;
  show(null);
  const hud = $('#hud');
  hud.classList.remove('hidden');
  hud.classList.toggle('split', settings.players > 1);
  hud.dataset.game = settings.game;
  hud.dataset.mode = settings.mode;
  $('#preview').style.display = settings.control === 'camera' ? '' : 'none';
  sound.play('beep');
}

function startMusic() {
  const [track, bpm] = G().music();
  sound.startMusic(track, bpm, G().syncClock ? games[0]?.time || 0 : 0);
}

// ----------------------------- игровой цикл -------------------------------
function loop(now) {
  requestAnimationFrame(loop);
  $('#cam-indicator').classList.toggle('hidden', !(tracker && tracker.cameraActive));
  let dt = Math.min(0.05, (now - lastT) / 1000); lastT = now;
  const n = settings.players;
  const cam = settings.control === 'camera' && tracker;

  if (cam && (state === 'setup' || state === 'countdown' || state === 'play' || state === 'pause')) tracker.detect(now);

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
      state = 'play'; sound.play('go'); startMusic();
      $('#center-msg').textContent = t(settings.game === 'run' ? 'go' : `${settings.game}.go`);
      setTimeout(() => { if (state === 'play') $('#center-msg').textContent = ''; }, 900);
    }
    if (cam) readMotion(now, false);
  }

  if (state === 'play') {
    // BoxBeat идёт по часам музыки, чтобы мишени точно попадали в бит
    if (G().syncClock) {
      const st = sound.songTime();
      if (st !== null) dt = Math.max(0, Math.min(0.1, st - games[0].time));
    }
    if (cam) readMotion(now, true);
    for (const g of games) g.update(dt);
    if (games.length && games.every((g) => g.over)) finish();
  }

  if (games.length && state !== 'menu' && state !== 'setup') {
    world.render(games, state === 'play' ? dt : 0, now / 1000);
    updateHud();
    if (cam) tracker.draw($('#preview'), { split: n > 1, laneGuides: settings.game === 'run' ? detectors.slice(0, n).map((d) => d.laneGuide()) : null });
  } else if (state === 'menu') {
    renderPreview(dt, now);
  }
}

// Превью игры на её странице: демо-игра в рамке справа сверху
function renderPreview(dt, now) {
  const slot = $('#preview-slot');
  const visible = page === 'game' && !sheetOpen();
  $('#stage').classList.toggle('in-preview', visible);
  $('#stage').classList.toggle('hidden', page !== 'game');
  if (page !== 'game') return;
  const r = slot.getBoundingClientRect();
  if (r.width < 10) return;
  world.setViewRect({ x: r.left, y: r.top, w: r.width, h: r.height });
  const g = G();
  if (!demo) { world.setPlayers(1, characterList(), g.View); demo = g.demo(); }
  g.demoStep(demo);
  demo.update(dt * g.demoSpeed);
  world.render([demo], dt, now / 1000);
}

// Крупная подсказка поверх камеры: что показать на текущем шаге калибровки
const CAL_DIRS = { stand: null, left: 'left', right: 'right', jump: 'up', squat: 'down', done: null };
function showCalPrompt(i, d, visible) {
  const el = $(`#cal-prompt-${i}`);
  const step = d.calStep in CAL_DIRS && d.calStep !== 'done' ? d.calStep : 'done';
  let pr = step === 'done' ? { dir: null, text: t('cal.done'), sub: '' } : { dir: CAL_DIRS[step], text: t('cal.' + step), sub: t(`cal.${step}.sub`) };
  if (!visible && !d.calibrated) pr = { dir: null, text: t('cal.far'), sub: t('cal.far.sub') };
  else if (d.needLegs && d.legsMissing && !d.calibrated) pr = { dir: null, text: t('cal.legs'), sub: t('cal.legs.sub') };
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
      G().apply(g, m);
    } else {
      if (settings.game === 'pose') g.setPose(null);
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
  const msgEl = $(`#hud-p${i} .hud-msg`);
  if (settings.game === 'run') {
    if (['coin', 'jump', 'hit', 'crash', 'lane', 'duck'].includes(e)) sound.play(e);
    if (e === 'hit') flash(msgEl, t('hitMsg'));
    if (e === 'crash') flash(msgEl, t('crashMsg'), 5000);
    return;
  }
  if (e === 'perfect' || e === 'good') {
    sound.play('coin');
    flash(msgEl, settings.game === 'pose' ? t('msg.wallPass') : t('msg.' + e), 600);
  } else if (e === 'miss') {
    sound.play('hit');
    flash(msgEl, t(settings.game === 'pose' ? 'msg.wallMiss' : 'msg.miss'), 600);
  } else if (e === 'punch') sound.play('lane');
}

function flash(el, text, ms = 1200) {
  el.textContent = text; clearTimeout(el._t);
  el._t = setTimeout(() => { el.textContent = ''; el._t = null; }, ms);
}

function updateHud() {
  const g0 = games[0];
  const training = settings.mode === 'training';
  const elapsed = Math.max(...games.map((g) => g.time));
  $('#timer').textContent = training ? `${fmtTime(elapsed)} / ${fmtTime(settings.duration)}` : fmtTime(elapsed);
  const ph = g0.phase;
  const label = settings.game === 'run' ? t('phase.' + ph.label) : t('level.' + ph.label);
  $('#phase').textContent = ph.nextIn != null && !g0.over ? `${label} · ${t('left')} ${fmtTime(Math.ceil(ph.nextIn))}` : label;
  games.forEach((g, i) => {
    const el = $(`#hud-p${i}`);
    el.querySelector('.hud-score').textContent = num(g.score);
    el.querySelector('.hud-kcal').textContent = kcalFor(g.stats());
    const progress = training ? g.time / settings.duration : g.phase.level;
    el.querySelector('.hud-progress-fill').style.height = Math.min(100, progress * 100) + '%';
    if (settings.game === 'run') {
      el.querySelector('.hud-coins').textContent = g.coins;
      updateArrowHint(el.querySelector('.arrow-hint'), state === 'play' ? g.hint() : null);
    } else {
      el.querySelector('.hud-combo').textContent = '×' + g.multiplier;
      const lives = el.querySelector('.hud-lives');
      const html = settings.mode === 'classic' ? Array.from({ length: g.maxLives }, (_, k) => `<svg class="ic ${k < g.lives ? '' : 'off'}"><use href="#i-heart"/></svg>`).join('') : '';
      if (lives._h !== html) { lives.innerHTML = html; lives._h = html; }
      if (settings.game === 'pose') updatePoseHint(el.querySelector('.pose-hint'), g);
    }
    const msg = el.querySelector('.hud-msg');
    if (!msg._t) msg.textContent = g.over ? t('finish') : '';
  });
}

// PoseFlow: значок и название следующей позы и шкала совпадения
function updatePoseHint(el, g) {
  const w = g.nextWall();
  const on = !!w && state === 'play' && g.progressOf(w) < 1;
  el.classList.toggle('on', on);
  if (!on) return;
  if (el._pose !== w.pose) {
    el._pose = w.pose;
    el.querySelector('.pose-ico').outerHTML = poseIcon(w.pose);
    el.querySelector('.pose-name').textContent = t('pose.' + w.pose);
  }
  el.querySelector('.pose-meter div').style.width = Math.round(g.match * 100) + '%';
}

const HINT_DIRS = { jump: 'up', duck: 'down', left: 'left', right: 'right' };
const HINT_HORIZON = 1.8;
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

// Грубая оценка калорий по MET: зависит от игры и интенсивности
function kcalFor(s, game = settings.game) {
  const met = (GAMES[game] || GAMES.run).met(s);
  return Math.round(met * settings.weight * ((s.time || 0) / 3600));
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

const RESULT_ROWS = {
  run: [['res.score', (s) => num(s.score)], ['res.stars', (s) => s.coins], ['res.dist', (s) => num(s.dist)],
    ['res.time', (s) => fmtTime(s.time)], ['res.jumps', (s) => s.jumps], ['res.ducks', (s) => s.ducks],
    ['res.lanes', (s) => s.laneChanges], ['res.hits', (s) => s.hits]],
  box: [['res.score', (s) => num(s.score)], ['res.time', (s) => fmtTime(s.time)], ['res.hitsN', (s) => s.hits],
    ['res.perfectN', (s) => s.perfect], ['res.missesN', (s) => s.misses], ['res.accuracy', (s) => s.accuracy],
    ['res.maxCombo', (s) => s.maxCombo], ['res.punches', (s) => s.punches]],
  pose: [['res.score', (s) => num(s.score)], ['res.time', (s) => fmtTime(s.time)], ['res.walls', (s) => s.walls],
    ['res.perfectN', (s) => s.perfect], ['res.missesN', (s) => s.misses], ['res.accuracy', (s) => s.accuracy],
    ['res.maxCombo', (s) => s.maxCombo]],
};

function finish() {
  state = 'results'; sound.stopMusic(); sound.play('finish');
  tracker?.stopCamera();
  $('#hud').classList.add('hidden');
  const id = settings.game;
  const stats = games.map((g) => g.stats());
  for (const st of stats) st.kcal = kcalFor(st);
  const rows = [...RESULT_ROWS[id], ['res.kcal', (s) => `≈ ${s.kcal} ${t('kcal')}`]].map(([k, f]) => [t(k), f]);
  const head = stats.length > 1 ? `<tr><th></th><th>${t('player1')}</th><th>${t('player2')}</th></tr>` : '';
  let html = `<table class="res">${head}${rows.map(([nm, f]) => `<tr><th>${nm}</th>${stats.map((s) => `<td>${f(s)}</td>`).join('')}</tr>`).join('')}</table>`;
  if (stats.length > 1) {
    const w = stats[0].score === stats[1].score ? t('res.draw') : t('res.win', { n: stats[0].score > stats[1].score ? 1 : 2 });
    html = `<div class="winner">${w}</div>` + html;
  }
  const hist = loadHistory();
  const prevBest = Math.max(0, ...hist.filter((r) => (r.game || 'run') === id && r.mode === settings.mode).flatMap((r) => r.results.map((x) => x.score)));
  const top = Math.max(...stats.map((s) => s.score));
  if (top > prevBest && hist.some((r) => (r.game || 'run') === id)) html = `<div class="winner">${t('res.record')}</div>` + html;
  if (!resultsSaved) {
    hist.push({
      date: new Date().toISOString(), game: id, mode: settings.mode, duration: settings.mode === 'training' ? settings.duration : null,
      level: id === 'run' ? undefined : settings.level, track: id === 'box' ? settings.track : undefined,
      players: stats.length, control: settings.control, results: stats,
    });
    localStorage.setItem('neonfit.history', JSON.stringify(hist.slice(-300)));
    resultsSaved = true;
  }
  $('#res-title').textContent = id === 'run' ? t(settings.mode === 'training' ? 'res.training' : 'res.classic') : `${t('game.' + id)} · ${t('res.' + id)}`;
  $('#res-body').innerHTML = html;
  show('results');
}

function toMenu() {
  tracker?.stopCamera();
  sound.stopMusic(); state = 'menu'; games = []; demo = null;
  $('#hud').classList.add('hidden');
  show('menu'); updateMenu();
}

// ------------------------------ клавиатура --------------------------------
window.addEventListener('keydown', (e) => {
  if (e.code === 'Space' && state !== 'menu') { e.preventDefault(); if (state === 'play') pause(t('pause.title')); else if (state === 'pause') resume(); return; }
  if (e.code === 'Escape') { if (sheetOpen()) closeSheet(); else if (state !== 'menu') toMenu(); return; }
  if (e.code === 'KeyC' && (state === 'play' || state === 'pause') && settings.control === 'camera') {
    detectors.forEach((d) => d.reset()); startSetup(true); return;
  }
  if (state !== 'play') return;
  const m = G().keys[e.code]; if (!m) return;
  let [i, act] = m;
  if (settings.players === 1) i = 0;
  const g = games[i]; if (!g) return;
  e.preventDefault();
  act(g);
});

// ------------------------------ утилиты -----------------------------------
function fmtTime(s) { s = Math.max(0, Math.floor(s)); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; }
function loading(text) { $('#loading').classList.toggle('hidden', !text); if (text) $('#loading-text').textContent = text; }
function alertBox(text) {
  $('#menu-error').textContent = text;
  $('#menu-error').classList.remove('hidden');
  page = 'game';
  show('menu'); updateMenu();
}
function loadSettings() {
  const d = {
    game: 'run', mode: 'training', duration: 300, players: 1, control: 'camera', character: 'guy', sens: 1, sound: true,
    weight: 65, weeklyGoal: 60, scene: 'city', lang: defaultLang(), level: 'medium', track: 'power',
  };
  let s;
  try { s = { ...d, ...JSON.parse(localStorage.getItem('neonfit.settings') || '{}') }; } catch { s = d; }
  if (!DURATIONS.includes(s.duration)) s.duration = 300;
  if (!['ru', 'en'].includes(s.lang)) s.lang = d.lang;
  if (!GAMES[s.game]) s.game = 'run';
  if (!BOX_LEVELS[s.level]) s.level = 'medium';
  if (!['sunset', 'power', 'flow'].includes(s.track)) s.track = 'power';
  if (!['city', 'nature'].includes(s.scene)) s.scene = 'city';
  return s;
}
function defaultLang() { return (navigator.language || 'ru').toLowerCase().startsWith('ru') ? 'ru' : 'en'; }
function saveSettings() { localStorage.setItem('neonfit.settings', JSON.stringify(settings)); }
function loadHistory() { try { return JSON.parse(localStorage.getItem('neonfit.history') || '[]'); } catch { return []; } }

initMenu();
show('menu');
requestAnimationFrame(loop);
// 3D-модели грузятся в фоне; пока их нет, видны процедурные фигуры
loadModels().then(() => {
  for (const k of Object.keys(charImages)) delete charImages[k];
  thumbs = {};
  if (state === 'menu') { demo = null; updateMenu(); }
}).catch(() => {});
// для автотестов в браузере
window.__moveverse = { get state() { return state; }, games: () => games, settings };
