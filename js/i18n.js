// Переводы интерфейса. Статичный текст в index.html помечен атрибутами:
//   data-i18n="key"                 → textContent
//   data-i18n-attr="attr:key;..."   → атрибуты (aria-label, title)
// Динамический текст в коде берётся через t('key', { параметры }).

const DICT = {
  ru: {
    'cam.indicator': 'Камера активна · видео обрабатывается только на этом устройстве',
    play: 'Играть', back: 'Назад', close: 'Закрыть', toMenu: 'В меню', min: 'мин', kcal: 'ккал',
    player1: 'Игрок 1', player2: 'Игрок 2', 'player.n': 'Игрок {n}',
    'tagline.city': 'кардио-забег по городу на закате', 'tagline.nature': 'кардио-забег по лугам на рассвете',
    'scene.city': 'Город на закате', 'scene.nature': 'Природа на рассвете',
    'scene.city.short': 'Город', 'scene.nature.short': 'Природа',
    'card.training': 'Настройки тренировки', 'card.character': 'Персонаж', 'card.progress': 'Прогресс', 'card.settings': 'Настройки',
    'card.setup': 'Настроить', 'card.choose': 'Выбрать', 'card.more': 'Подробнее', 'card.change': 'Изменить',
    'start.title': 'Перед стартом', 'start.scene': 'Локация', 'start.mode': 'Тип тренировки', 'start.duration': 'Длительность',
    'start.players': 'Игроки', 'start.control': 'Управление', 'start.character': 'Персонаж', 'start.go': 'Старт',
    'mode.training': 'Тренировка', 'mode.training.desc': 'На время, 2–15 минут. Столкновение отнимает 10 звёзд, но забег продолжается.',
    'mode.classic': 'Быстрый забег', 'mode.classic.desc': 'На рекорд, до первого столкновения.',
    'mode.training.short': 'На время', 'mode.classic.short': 'На рекорд',
    min2: '2 мин', min3: '3 мин', min5: '5 мин', min10: '10 мин', min15: '15 мин', 'min.n': '{n} мин',
    'players.one': 'Один', 'players.two': 'Вдвоём', 'players.one.chip': 'один игрок', 'players.two.chip': 'вдвоём',
    'control.camera': 'Камера', 'control.keyboard': 'Клавиатура',
    'hint.training.short': 'Ускорение каждые 10 секунд. Столкновение отнимает 10 звёзд, но забег продолжается.',
    'hint.training.long': 'Ускорение каждые 10 секунд и интервалы по 3 минуты с отдыхом. Столкновение отнимает 10 звёзд, но забег продолжается.',
    'hint.classic': 'Бег до первого столкновения, каждые 10 секунд быстрее.',
    'char.guy': 'Парень', 'char.girl': 'Девушка',
    'char.guy.desc': 'Худи, джоггеры, кроссовки', 'char.girl.desc': 'Светлая куртка, топ, широкие карго',
    'char.second': 'Вдвоём второй игрок получает другого персонажа.',
    'progress.goal': 'Цель на неделю', 'progress.streak': 'дней подряд', 'progress.count': 'тренировок',
    'progress.minutes': 'минут всего', 'progress.km': 'км пробежал персонаж', 'progress.kcal': 'ккал, примерно',
    'progress.chart': 'Минуты', 'progress.d7': '7 дней', 'progress.d30': '30 дней', 'progress.w8': '8 недель',
    'progress.recent': 'Последние тренировки',
    'progress.note': 'История хранится только в этом браузере на этом компьютере и никуда не отправляется. Чтобы не потерять её или перенести на другой компьютер, сохрани файл и загрузи его там.',
    'progress.export': 'Сохранить историю в файл', 'progress.import': 'Загрузить из файла',
    'progress.clear': 'Очистить историю', 'progress.clear.confirm': 'Точно удалить всю историю?',
    'progress.week': '{wk} из {goal} мин за неделю', 'progress.week.long': '{wk} из {goal} мин на этой неделе',
    'progress.goal.done': 'Цель недели выполнена: {wk} мин 🎉',
    'progress.records': 'Рекорды: тренировка <b>{t}</b> очков · быстрый забег <b>{c}</b> · дистанция <b>{d} м</b> · звёзды <b>{s}</b>',
    'progress.empty': 'Пока нет результатов. Первая пробежка ждёт.', 'progress.emptyList': 'Здесь появятся твои тренировки.',
    'progress.importError': 'Не получилось прочитать файл. Нужен файл, сохранённый кнопкой «Сохранить историю в файл».',
    'progress.pts': 'очк.', 'days': ['день', 'дня', 'дней'],
    wd: ['Вс', 'Пн', 'Вт', 'Ср', 'Чт', 'Пт', 'Сб'],
    'settings.sens': 'Чувствительность движений',
    'settings.sens.hint': 'Больше — движения засчитываются раньше и при меньшей амплитуде. Если бывают ложные срабатывания, уменьши.',
    'settings.sound': 'Звук и музыка', 'settings.weight': 'Вес для оценки калорий, кг',
    'settings.keys': 'Клавиатура: игрок 1 стрелки, игрок 2 W A S D · пробел пауза · Esc меню · C перекалибровка',
    'settings.privacy': 'Видео с камеры обрабатывается только на этом устройстве и никуда не отправляется. Пока камера включена, вверху экрана горит значок.',
    'sum.sens': 'Чувствительность', 'sum.sound': 'Звук', 'sum.weight': 'Вес', on: 'вкл', off: 'выкл', kg: 'кг',
    'setup.title': 'Подготовка', 'setup.title2': 'Подготовка: двое игроков',
    'setup.s1': 'Освободи место около 2×2 м, убери провода с пола. Лучше в кроссовках.',
    'setup.s2': 'Отойди от ноутбука на 2–3 м, чтобы камера видела тебя от головы до колен.',
    'setup.s3': 'Встань в центре своей рамки и замри на пару секунд.',
    'setup.s4': 'Дальше по подсказкам на экране один раз покажи: шаг влево с рукой влево, шаг вправо с рукой вправо, прыжок и присед. Двигайся так же, как будешь в игре: игра подстроится под тебя.',
    'setup.s5': 'Во время игры беги на месте в темпе персонажа. Чтобы сменить дорожку, шагни в сторону и вытяни туда же руку. Светящаяся стрелка подскажет, что делать перед препятствием.',
    'setup.skip': 'Начать без ожидания', 'setup.skip.title': 'Непоказанные движения возьмут настройки по умолчанию',
    'setup.notVisible': 'не вижу тебя целиком, отойди дальше', 'setup.ready': 'Готово! Поехали',
    'setup.follow': 'Повторяй движения по подсказкам на камере',
    'cal.stand': 'Замри', 'cal.stand.sub': 'встань в центр рамки',
    'cal.left': 'Шаг влево', 'cal.left.sub': 'левую руку в сторону, потом обратно в центр',
    'cal.right': 'Шаг вправо', 'cal.right.sub': 'правую руку в сторону, потом обратно в центр',
    'cal.jump': 'Подпрыгни', 'cal.jump.sub': 'как в игре', 'cal.squat': 'Присядь', 'cal.squat.sub': 'и встань',
    'cal.done': 'Готово!', 'cal.good': 'Отлично!', 'cal.far': 'Отойди дальше', 'cal.far.sub': 'камера должна видеть тебя до колен',
    loadingCam: 'Включаю камеру и загружаю распознавание движений…', loading: 'Загрузка…',
    camError: 'Не получилось включить камеру. Проверь, что браузеру разрешён доступ к камере (на Mac: Системные настройки → Конфиденциальность → Камера). Пока можно играть клавиатурой.',
    'pause.title': 'Пауза', 'pause.resume': 'Продолжить', 'pause.recal': 'Перекалибровать',
    'pause.hint': 'Обе руки над головой на секунду тоже ставят и снимают паузу.',
    'pause.gesture': 'Пауза жестом (руки вверх)', 'pause.lost1': 'Не вижу тебя в кадре. Вернись на место.',
    'pause.lostN': 'Не вижу игрока {n}. Вернись в кадр.',
    go: 'Беги!', finish: 'Финиш', hitMsg: '−10 звёзд', crashMsg: 'Столкновение!', 'hud.stars': 'звёзд', left: 'ещё',
    'hint.jump': 'прыжок', 'hint.duck': 'присед', 'hint.left': 'влево', 'hint.right': 'вправо',
    'phase.ramp': 'Разгон', 'phase.max': 'Максимум', 'phase.warmup': 'Разминка', 'phase.tempo': 'Темп',
    'phase.faster': 'Быстрее', 'phase.fast': 'Быстро', 'phase.rest': 'Отдых', 'phase.peak': 'Максимум', 'phase.finish': 'Финишный рывок',
    'res.again': 'Ещё раз', 'res.training': 'Тренировка завершена', 'res.classic': 'Забег окончен',
    'res.score': 'Очки', 'res.stars': 'Звёзды', 'res.dist': 'Дистанция, м', 'res.time': 'Время', 'res.jumps': 'Прыжки',
    'res.ducks': 'Приседания', 'res.lanes': 'Смены дорожки', 'res.hits': 'Столкновения', 'res.kcal': 'Калории (примерно)',
    'res.draw': 'Ничья!', 'res.win': 'Победа игрока {n}!', 'res.record': 'Новый рекорд!',
    locale: 'ru-RU',
  },
  en: {
    'cam.indicator': 'Camera on · video is processed only on this device',
    play: 'Play', back: 'Back', close: 'Close', toMenu: 'Menu', min: 'min', kcal: 'kcal',
    player1: 'Player 1', player2: 'Player 2', 'player.n': 'Player {n}',
    'tagline.city': 'a cardio run through the city at sunset', 'tagline.nature': 'a cardio run through the meadows at sunrise',
    'scene.city': 'City at sunset', 'scene.nature': 'Nature at sunrise',
    'scene.city.short': 'City', 'scene.nature.short': 'Nature',
    'card.training': 'Workout settings', 'card.character': 'Character', 'card.progress': 'Progress', 'card.settings': 'Settings',
    'card.setup': 'Set up', 'card.choose': 'Choose', 'card.more': 'Details', 'card.change': 'Change',
    'start.title': 'Before you start', 'start.scene': 'Location', 'start.mode': 'Workout type', 'start.duration': 'Duration',
    'start.players': 'Players', 'start.control': 'Controls', 'start.character': 'Character', 'start.go': 'Start',
    'mode.training': 'Workout', 'mode.training.desc': 'Timed, 2–15 minutes. A hit costs 10 stars, but the run goes on.',
    'mode.classic': 'Quick run', 'mode.classic.desc': 'Go for a record, until the first hit.',
    'mode.training.short': 'Timed', 'mode.classic.short': 'For a record',
    min2: '2 min', min3: '3 min', min5: '5 min', min10: '10 min', min15: '15 min', 'min.n': '{n} min',
    'players.one': 'Solo', 'players.two': 'Two players', 'players.one.chip': 'solo', 'players.two.chip': 'two players',
    'control.camera': 'Camera', 'control.keyboard': 'Keyboard',
    'hint.training.short': 'Speeds up every 10 seconds. A hit costs 10 stars, but the run goes on.',
    'hint.training.long': 'Speeds up every 10 seconds, with 3-minute intervals and rest. A hit costs 10 stars, but the run goes on.',
    'hint.classic': 'Run until the first hit, faster every 10 seconds.',
    'char.guy': 'Guy', 'char.girl': 'Girl',
    'char.guy.desc': 'Hoodie, joggers, sneakers', 'char.girl.desc': 'Light jacket, crop top, wide cargo pants',
    'char.second': 'With two players, the second one gets the other character.',
    'progress.goal': 'Weekly goal', 'progress.streak': 'day streak', 'progress.count': 'workouts',
    'progress.minutes': 'minutes total', 'progress.km': 'km run by the character', 'progress.kcal': 'kcal, approx.',
    'progress.chart': 'Minutes', 'progress.d7': '7 days', 'progress.d30': '30 days', 'progress.w8': '8 weeks',
    'progress.recent': 'Recent workouts',
    'progress.note': 'Your history is stored only in this browser on this computer and is never sent anywhere. To keep it safe or move it to another computer, save it to a file and load it there.',
    'progress.export': 'Save history to a file', 'progress.import': 'Load from a file',
    'progress.clear': 'Clear history', 'progress.clear.confirm': 'Really delete all history?',
    'progress.week': '{wk} of {goal} min this week', 'progress.week.long': '{wk} of {goal} min this week',
    'progress.goal.done': 'Weekly goal reached: {wk} min 🎉',
    'progress.records': 'Records: workout <b>{t}</b> points · quick run <b>{c}</b> · distance <b>{d} m</b> · stars <b>{s}</b>',
    'progress.empty': 'No results yet. Your first run is waiting.', 'progress.emptyList': 'Your workouts will appear here.',
    'progress.importError': 'Could not read the file. Use a file saved with “Save history to a file”.',
    'progress.pts': 'pts', 'days': ['day', 'days', 'days'],
    wd: ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'],
    'settings.sens': 'Motion sensitivity',
    'settings.sens.hint': 'Higher means moves count earlier and with a smaller range. Lower it if you get false triggers.',
    'settings.sound': 'Sound and music', 'settings.weight': 'Weight for calorie estimate, kg',
    'settings.keys': 'Keyboard: player 1 arrows, player 2 W A S D · Space pause · Esc menu · C recalibrate',
    'settings.privacy': 'Camera video is processed only on this device and is never sent anywhere. While the camera is on, an indicator is shown at the top of the screen.',
    'sum.sens': 'Sensitivity', 'sum.sound': 'Sound', 'sum.weight': 'Weight', on: 'on', off: 'off', kg: 'kg',
    'setup.title': 'Get ready', 'setup.title2': 'Get ready: two players',
    'setup.s1': 'Clear a space of about 2×2 m and remove any cables from the floor. Sneakers are best.',
    'setup.s2': 'Step 2–3 m back from the laptop so the camera sees you from head to knees.',
    'setup.s3': 'Stand in the middle of your frame and hold still for a couple of seconds.',
    'setup.s4': 'Then follow the prompts and show each move once: step left with your left arm out, step right with your right arm out, jump and squat. Move the way you will in the game, and it will adjust to you.',
    'setup.s5': 'During the run, jog in place at the character’s pace. To change lanes, step to the side and stretch your arm the same way. A glowing arrow shows what to do before each obstacle.',
    'setup.skip': 'Start now', 'setup.skip.title': 'Moves you did not show will use the default settings',
    'setup.notVisible': 'I can’t see all of you, step back', 'setup.ready': 'Ready! Let’s go',
    'setup.follow': 'Follow the prompts on the camera view',
    'cal.stand': 'Hold still', 'cal.stand.sub': 'stand in the middle of the frame',
    'cal.left': 'Step left', 'cal.left.sub': 'left arm out, then back to the middle',
    'cal.right': 'Step right', 'cal.right.sub': 'right arm out, then back to the middle',
    'cal.jump': 'Jump', 'cal.jump.sub': 'like in the game', 'cal.squat': 'Squat', 'cal.squat.sub': 'and stand up',
    'cal.done': 'Ready!', 'cal.good': 'Great!', 'cal.far': 'Step back', 'cal.far.sub': 'the camera should see you down to your knees',
    loadingCam: 'Turning on the camera and loading motion tracking…', loading: 'Loading…',
    camError: 'Could not turn on the camera. Check that the browser is allowed to use it (on a Mac: System Settings → Privacy → Camera). You can play with the keyboard for now.',
    'pause.title': 'Paused', 'pause.resume': 'Resume', 'pause.recal': 'Recalibrate',
    'pause.hint': 'Raising both hands above your head for a second also pauses and resumes.',
    'pause.gesture': 'Paused by gesture (hands up)', 'pause.lost1': 'I can’t see you. Please step back into the frame.',
    'pause.lostN': 'I can’t see player {n}. Please step back into the frame.',
    go: 'Run!', finish: 'Finish', hitMsg: '−10 stars', crashMsg: 'Crash!', 'hud.stars': 'stars', left: 'left',
    'hint.jump': 'jump', 'hint.duck': 'duck', 'hint.left': 'left', 'hint.right': 'right',
    'phase.ramp': 'Warming up', 'phase.max': 'Top speed', 'phase.warmup': 'Warm-up', 'phase.tempo': 'Tempo',
    'phase.faster': 'Faster', 'phase.fast': 'Fast', 'phase.rest': 'Rest', 'phase.peak': 'Peak', 'phase.finish': 'Final sprint',
    'res.again': 'Again', 'res.training': 'Workout complete', 'res.classic': 'Run over',
    'res.score': 'Score', 'res.stars': 'Stars', 'res.dist': 'Distance, m', 'res.time': 'Time', 'res.jumps': 'Jumps',
    'res.ducks': 'Squats', 'res.lanes': 'Lane changes', 'res.hits': 'Hits', 'res.kcal': 'Calories (approx.)',
    'res.draw': 'It’s a draw!', 'res.win': 'Player {n} wins!', 'res.record': 'New record!',
    locale: 'en-US',
  },
};

export const LANGS = Object.keys(DICT);
let lang = 'ru';

export function setLang(l) { lang = DICT[l] ? l : 'ru'; document.documentElement.lang = lang; }
export function getLang() { return lang; }

// t('key', { n: 2 }) → строка с подставленными параметрами; массивы возвращаются как есть
export function t(key, params) {
  const v = DICT[lang][key] ?? DICT.ru[key] ?? key;
  if (typeof v !== 'string' || !params) return v;
  return v.replace(/\{(\w+)\}/g, (_, k) => (params[k] ?? ''));
}

// Склонение: plural(5, 'days') → «дней» / «days»
export function plural(n, key) {
  const [one, few, many] = t(key);
  if (lang !== 'ru') return n === 1 ? one : few;
  const a = Math.abs(n) % 100, b = a % 10;
  return a > 10 && a < 20 ? many : b === 1 ? one : b >= 2 && b <= 4 ? few : many;
}

// Перевести всю статичную разметку
export function applyI18n(root = document) {
  root.querySelectorAll('[data-i18n]').forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll('[data-i18n-attr]').forEach((el) => {
    for (const pair of el.dataset.i18nAttr.split(';')) {
      const [attr, key] = pair.split(':');
      el.setAttribute(attr, t(key));
    }
  });
}

// Для тестов: все ли ключи есть в обоих языках
export function missingKeys() {
  const out = [];
  for (const l of LANGS) for (const k of Object.keys(DICT.ru)) if (!(k in DICT[l])) out.push(`${l}:${k}`);
  for (const k of Object.keys(DICT.en)) if (!(k in DICT.ru)) out.push(`ru:${k}`);
  return out;
}
