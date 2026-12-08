import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { missingKeys, t, setLang, plural } from '../js/i18n.js';

// В Node нет document: setLang трогает только documentElement.lang
globalThis.document = { documentElement: {} };

test('у русского и английского одинаковый набор ключей', () => {
  assert.deepEqual(missingKeys(), []);
});

test('все ключи из разметки и кода есть в словаре', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8');
  const keys = [...html.matchAll(/data-i18n="([^"]+)"/g)].map((m) => m[1])
    .concat([...html.matchAll(/data-i18n-attr="([^"]+)"/g)].flatMap((m) => m[1].split(';').map((p) => p.split(':')[1])));
  setLang('ru');
  for (const k of keys) assert.notEqual(t(k), k, `нет перевода для ${k}`);
});

test('подстановка параметров и склонение', () => {
  setLang('en');
  assert.equal(t('res.win', { n: 2 }), 'Player 2 wins!');
  assert.equal(plural(1, 'days'), 'day');
  setLang('ru');
  assert.equal(plural(3, 'days'), 'дня');
  assert.equal(plural(11, 'days'), 'дней');
  assert.equal(plural(21, 'days'), 'день');
});
