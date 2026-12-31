// Every rule gets a text it must catch and a text it must leave alone.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { judge, RULES } from '../src/rules.mjs';

const run = ({ source, lang = 'de', style = 'icu', language = {}, passport = {}, id = 'x', ...rest }, text) =>
  judge({ id, sources: [source].flat(), text, locale: lang, style, language, passport: { source: 'en', ...passport }, ...rest });

const CASES = [
  { rule: 'syntax', source: '{n, plural, one{# file} other{# files}}', bad: '{n, plural, one{# Datei} other{# Dateien}', good: '{n, plural, one{# Datei} other{# Dateien}}' },
  { rule: 'syntax', name: 'an ICU plural inside i18next braces', style: 'i18next', source: '{{count}} files', bad: '{{count}} Datei{{count, plural, one {} other {en}}}', good: '{{count}} Dateien' },
  { rule: 'placeholders', name: 'a lost name', source: 'Hi {name}, welcome', bad: 'Hallo, willkommen', good: 'Willkommen, {name}' },
  { rule: 'placeholders', name: 'a translated name', source: 'Hi {name}', bad: 'Hallo {Name}', good: 'Hallo {name}' },
  { rule: 'placeholders', name: 'lost in one branch only', source: '{n, plural, one{# file in {folder}} other{# files in {folder}}}', bad: '{n, plural, one{# Datei} other{# Dateien in {folder}}}', good: '{n, plural, one{# Datei in {folder}} other{# Dateien in {folder}}}' },
  { rule: 'placeholders', name: 'i18next', style: 'i18next', source: 'Hi {{name}}', bad: 'Hallo {name}', good: 'Hallo {{name}}' },
  { rule: 'placeholders', name: 'printf', source: '%1$s sent %2$d files', bad: '%1$s hat Dateien gesendet', good: '%2$d Dateien von %1$s' },
  { rule: 'placeholders', name: 'tags', source: 'Read the <b>rules</b>', bad: 'Lies die <b>Regeln', good: 'Lies die <b>Regeln</b>' },
  { rule: 'digits', name: 'a changed number', source: 'Save 30%', bad: 'Spare 50 %', good: 'Spare 30 %' },
  { rule: 'digits', name: 'a lost number', source: 'Kept for 30 days', bad: 'Wird lange aufbewahrt', good: 'Wird 30 Tage aufbewahrt' },
  { rule: 'digits', name: 'the same number written another way', source: '1,000 songs from 1pm, 200K a day, since 2025-05-28', bad: '1.000 Lieder ab 14:00 Uhr, 200.000 am Tag, seit 28.05.2025', good: '1.000 Lieder ab 13:00 Uhr, 200.000 am Tag, seit 28.05.2025' },
  { rule: 'plural', name: '1 for 21', lang: 'ru', source: '{n, plural, one{# file} other{# files}}', bad: '{n, plural, one{1 файл} few{# файла} many{# файлов} other{# файла}}', good: '{n, plural, one{# файл} few{# файла} many{# файлов} other{# файла}}' },
  { rule: 'plural', name: 'a missing form', lang: 'pl', strict: true, source: '{n, plural, one{# file} other{# files}}', bad: '{n, plural, one{# plik} other{# pliku}}', good: '{n, plural, one{# plik} few{# pliki} many{# plików} other{# pliku}}' },
  { rule: 'plural', name: 'the number is gone', lang: 'ja', source: '{n, plural, one{# file} other{# files}}', bad: 'ファイル', good: '{n, plural, other{# 個のファイル}}' },
  { rule: 'plural', name: 'the number is gone in one branch', source: '{n, plural, one{# file} other{# files}}', bad: '{n, plural, one{# Datei} other{Dateien}}', good: '{n, plural, one{# Datei} other{# Dateien}}' },
  { rule: 'plural', name: 'a second plural of the same number may stay silent', source: 'Delete {n, plural, one{# file} other{# files}} with {n, plural, one{its copy} other{their copies}}', bad: '{n, plural, one{Datei} other{Dateien}} mit {n, plural, one{Kopie} other{Kopien}} löschen', good: '{n, plural, one{# Datei} other{# Dateien}} mit {n, plural, one{Kopie} other{Kopien}} löschen' },
  { rule: 'address', name: 'Sie in a du app', language: { address: 'informal' }, source: 'Please choose a file', bad: 'Bitte wählen Sie eine Datei', good: 'Bitte wähle eine Datei' },
  { rule: 'address', name: 'du in a Sie app', language: { address: 'formal' }, source: 'Delete your files', bad: 'Lösche deine Dateien', good: 'Löschen Sie Ihre Dateien' },
  { rule: 'address', name: 'Sie that means "you" and Sie that means "it"', language: { address: 'informal' }, source: 'You can change your plan. It costs {price}.', bad: 'Sie können den Tarif ändern. Er kostet {price}.', good: 'Du kannst die Stufe ändern. Sie kostet {price}.' },
  { rule: 'address', name: 'Sie that means "they"', language: { address: 'informal' }, source: 'The files are old. They will be deleted.', bad: 'Die Dateien sind alt. Löschen Sie alle.', good: 'Die Dateien sind alt. Sie werden gelöscht.' },
  { rule: 'address', name: 'French', lang: 'fr', language: { address: 'informal' }, source: 'Your meeting is saved', bad: 'Votre rendez-vous est enregistré', good: 'Ton rendez-vous est enregistré' },
  { rule: 'address', name: 'Russian', lang: 'ru', language: { address: 'informal' }, source: 'Press the button on the site', bad: 'Нажмите кнопку на сайте', good: 'Нажми кнопку на сайте' },
  { rule: 'address', name: 'own words', lang: 'sv', language: { breach: ['Ni', 'er*'] }, source: 'Choose your file', bad: 'Välj er fil', good: 'Välj din fil' },
  { rule: 'glossary', language: { glossary: { episode: ['Folge*'] } }, source: 'Delete episodes', bad: 'Episoden löschen', good: 'Folgen löschen' },
  { rule: 'glossary', name: 'a phrase', lang: 'pl', language: { glossary: { 'sleep timer': ['wyłącznik* czasow*'] } }, source: 'Set a sleep timer', bad: 'Ustaw minutnik', good: 'Ustaw wyłącznik czasowy' },
  { rule: 'keep', passport: { keep: ['Larkcast'] }, source: 'Open Larkcast', bad: 'Öffne Lerchencast', good: 'Öffne Larkcast' },
  { rule: 'leftover', name: 'a whole sentence', source: 'The title cannot be empty', bad: 'The title cannot be empty', good: 'Der Titel darf nicht leer sein' },
  { rule: 'leftover', name: 'half a sentence', source: 'Try again with your phone', bad: 'Try again with your Handy', good: 'Versuche es mit deinem Handy' },
  { rule: 'leftover', name: 'another script', lang: 'ru', source: 'Clear the queue', bad: 'Очистить queue', good: 'Очистить очередь' },
  { rule: 'length', passport: { maxLength: { '*Button': 10 } }, id: 'saveButton', source: 'Save', bad: 'Änderungen sichern', good: 'Sichern' },
  { rule: 'length', name: 'the longest branch counts, not the ICU code', id: 'b', language: { maxLength: { b: 12 } }, source: '{n, plural, one{# file} other{# files}}', bad: '{n, plural, one{# Datei} other{# Dateien gewählt}}', good: '{n, plural, one{# Datei} other{# Dateien}}' },
];

for (const { rule, name, bad, good, ...setup } of CASES) {
  test(`${rule}${name ? `: ${name}` : ''}`, () => {
    const caught = run(setup, bad), clean = run(setup, good);
    assert.ok(caught.some((f) => f.rule === rule && f.level === 'error'), `not caught: ${bad}\n${JSON.stringify(caught)}`);
    assert.deepEqual(clean.filter((f) => f.level === 'error' || f.rule === rule), [], `false alarm: ${good}`);
  });
}

test('every rule has a case', () => {
  assert.deepEqual(Object.keys(RULES).filter((rule) => !CASES.some((c) => c.rule === rule)), []);
});

test('a rule can be switched off for a key, stars included', () => {
  const setup = { id: 'prompts.first', language: { address: 'formal' }, source: 'Give me advice' };
  assert.equal(run(setup, 'Gib mir Rat').length, 1);
  assert.deepEqual(run({ ...setup, passport: { ignore: { 'prompts.*': ['address'] } } }, 'Gib mir Rat'), []);
});

test('a single word that stays the same is only a question', () => {
  assert.deepEqual(run({ source: 'Podcast' }, 'Podcast').map((f) => f.level), ['warning']);
  assert.deepEqual(run({ source: 'Podcast', language: { keep: ['Podcast'] } }, 'Podcast'), []);
});

test('digits inside names are not numbers', () => {
  assert.deepEqual(run({ source: 'Set up two-factor authentication' }, '2FA einrichten'), []);
});
