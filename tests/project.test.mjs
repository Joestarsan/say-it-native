// The whole way: files on disk, the command line, what is written and what is not.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import { drift } from '../src/drift.mjs';
import { put, read, strings } from '../src/json.mjs';

const root = join(dirname(fileURLToPath(import.meta.url)), '..'), temp = mkdtempSync(join(tmpdir(), 'say-it-native-'));
after(() => rmSync(temp, { recursive: true, force: true }));
let n = 0;
function project(files) {
  const dir = join(temp, String(n++));
  for (const [name, body] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), typeof body === 'string' ? body : `${JSON.stringify(body, null, 2)}\n`);
  }
  const text = (name) => readFileSync(join(dir, name), 'utf8');
  return {
    text, json: (name) => JSON.parse(text(name)), has: (name) => existsSync(join(dir, name)), put: (name, body) => writeFileSync(join(dir, name), JSON.stringify(body)),
    run: (...args) => { const r = spawnSync(process.execPath, [join(root, 'say-it-native.mjs'), ...args.map((a) => (/^batch.*json$/.test(a) ? join(dir, a) : a)), '--root', dir], { encoding: 'utf8' }); return { code: r.status, out: r.stdout + r.stderr }; },
  };
}
const passport = (languages, more = {}) => ({ confirmed: true, source: 'en', files: ['l10n/app_{lang}.arb'], style: 'flutter', languages, ...more });

test('a changed string leaves the rest of the file alone, byte for byte', () => {
  const raw = '{\r\n\t"10": "ten",\r\n\t"2" : "two",\r\n\t"a": { "b": "x",  "c": [1, "y"] }\r\n}\r\n';
  assert.equal(put(raw, ['a', 'b'], 'z'), raw.replace('"x"', '"z"'));
  assert.equal(put(raw, ['a', 'c', '1'], 'z'), raw.replace('"y"', '"z"'));
  assert.deepEqual(strings(read(raw)).map((s) => s.path.join('.')), ['10', '2', 'a.b', 'a.c.1']);
});

test('a new string takes the place it has in the source', () => {
  const source = read('{"a": "1", "b": "2", "g": {"x": "3", "y": {"z": "4"}}, "c": "5"}');
  assert.equal(put('{\n  "a": "1",\n  "c": "5"\n}\n', ['b'], 'B', source), '{\n  "a": "1",\n  "b": "B",\n  "c": "5"\n}\n');
  assert.equal(put('{\n  "b": "2"\n}\n', ['a'], 'A', source), '{\n  "a": "A",\n  "b": "2"\n}\n');
  assert.equal(put('{\n    "a": "1"\n}\n', ['g', 'y', 'z'], 'Z', source), '{\n    "a": "1",\n    "g": {\n        "y": {\n            "z": "Z"\n        }\n    }\n}\n');
  assert.equal(put('{"a": "1"}', ['b'], 'B', source), '{"a": "1", "b": "B"}');
  assert.equal(put('{}\n', ['a'], 'A "q"', source), '{\n  "a": "A \\"q\\""\n}\n');
});

test('broken JSON is refused with a line', () => {
  for (const bad of ['{"a": "1",}', '{"a" "1"}', '{"a": "1"', '{"a": tru}', '{"a": "1"} x']) assert.throws(() => read(bad), /not valid JSON at line 1/, bad);
});

const EN = { '@@locale': 'en', hello: 'Hello {name}', '@hello': { description: 'Greeting', placeholders: { name: {} } }, files: '{n, plural, one{{n} file} other{{n} files}}', bye: 'See you' };

test('apply writes all or nothing', () => {
  const p = project({ 'l10n/app_en.arb': EN, 'l10n/app_de.arb': { '@@locale': 'de', bye: 'Bis bald' }, 'say-it-native.json': passport({ de: { address: 'informal' } }), 'batch1.json': { hello: 'Hallo {name}', files: '{n, plural, one{{n} Datei} other{Dateien}}' }, 'batch2.json': [{ key: 'hello', text: 'Hallo {name}' }, { key: 'files', text: '{n, plural, one{{n} Datei} other{{n} Dateien}}', why: 'number' }] });
  const before = p.text('l10n/app_de.arb'), first = p.run('apply', 'de', 'batch1.json');
  assert.equal(first.code, 1);
  assert.match(first.out, /files {2}\(plural\)[\s\S]*1 of 2 need repair\. Nothing was written/);
  assert.equal(p.text('l10n/app_de.arb'), before);
  assert.equal(p.run('apply', 'de', 'batch2.json').code, 0);
  assert.deepEqual(Object.keys(p.json('l10n/app_de.arb')), ['@@locale', 'hello', 'files', 'bye']);
});

test('a draft passport blocks writing, not checking', () => {
  const p = project({ 'l10n/app_en.arb': EN, 'batch.json': { bye: 'Bis bald' }, 'say-it-native.json': passport({ de: {} }, { confirmed: false }) });
  const answer = p.run('apply', 'de', 'batch.json');
  assert.equal(answer.code, 2);
  assert.match(answer.out, /still a draft/);
  assert.equal(p.has('l10n/app_de.arb'), false);
  assert.equal(p.run('check', 'de').code, 0);
});

test('unknown keys and wrong types are refused', () => {
  const p = project({ 'l10n/app_en.arb': EN, 'say-it-native.json': passport({ de: {} }), 'batch1.json': { nope: 'x' }, 'batch2.json': { bye: 5 } });
  assert.match(p.run('apply', 'de', 'batch1.json').out, /no such key/);
  assert.match(p.run('apply', 'de', 'batch2.json').out, /must be a text/);
});

test('init drafts a passport, hears the tone and remembers the source', () => {
  const p = project({
    'l10n/app_en.arb': { a: 'Your files', b: 'Delete your account?', c: 'Name' },
    'l10n/app_de.arb': { a: 'Deine Dateien', b: 'Möchten Sie Ihr Konto löschen?', c: 'Name' }, 'l10n/app_fr.arb': { a: 'Vos fichiers' },
  });
  assert.equal(p.run('init').code, 0);
  const made = p.json('say-it-native.json');
  assert.deepEqual([made.confirmed, made.files, made.style, made.languages.de.address, made.languages.fr.address], [false, ['l10n/app_{lang}.arb'], 'flutter', null, 'formal']);
  assert.equal(p.run('init').code, 2);
  const todo = (lang) => JSON.parse(p.run('todo', lang).out);
  assert.deepEqual(todo('fr').texts.map((t) => t.key), ['b', 'c']);
  assert.equal(todo('de').left, 0);
  p.put('l10n/app_en.arb', { a: 'Your photos', b: 'Delete your account?', c: 'Name' });
  assert.deepEqual(todo('de').texts, [{ key: 'a', source: 'Your photos', why: 'the source text changed', now: { a: 'Deine Dateien' } }]);
});

test('i18next: the needed plural keys are asked for, checked together and written next to each other', () => {
  const p = project({
    'locales/en/common.json': { file_one: '{{count}} file', file_other: '{{count}} files', menu: { open: 'Open' } }, 'locales/en/extra.json': { hi: 'Hi {{name}}' }, 'locales/ru/common.json': { menu: { open: 'Открыть' } },
    'batch1.json': { 'common:file_one': '1 файл', 'common:file_few': '{{count}} файла', 'common:file_many': '{{count}} файлов', 'common:file_other': '{{count}} файла' },
    'batch2.json': { 'common:file_one': '{{count}} файл', 'common:file_few': '{{count}} файла', 'common:file_many': '{{count}} файлов', 'common:file_other': '{{count}} файла', 'extra:hi': 'Привет, {{name}}' },
    'batch3.json': { 'common:file_one': '{{count}} файл', 'common:file_other': '{{count}} файла' },
  });
  p.run('init');
  p.put('say-it-native.json', { ...p.json('say-it-native.json'), confirmed: true });
  assert.deepEqual([p.json('say-it-native.json').files, p.json('say-it-native.json').style], [['locales/{lang}/*.json'], 'i18next']);
  assert.deepEqual(JSON.parse(p.run('todo', 'ru').out).texts[0].write, ['common:file_many', 'common:file_one', 'common:file_few', 'common:file_other']);
  assert.match(p.run('apply', 'ru', 'batch1.json').out, /21 shows "1 файл"/);
  assert.match(p.run('apply', 'ru', 'batch3.json').out, /also needs "many" and "few"/);
  assert.equal(p.run('apply', 'ru', 'batch2.json').code, 0);
  assert.deepEqual(Object.keys(p.json('locales/ru/common.json')), ['file_one', 'file_few', 'file_many', 'file_other', 'menu']);
  assert.deepEqual(p.json('locales/ru/extra.json'), { hi: 'Привет, {{name}}' });
});

test('check without a passport takes the majority as the tone', () => {
  const p = project({ 'i18n/en.json': { a: 'Your file', b: 'Your photo', c: 'Choose your photo' }, 'i18n/de.json': { a: 'Deine Datei', b: 'Dein Foto', c: 'Wählen Sie Ihr Foto' } });
  const { code, out } = p.run('check', '--json'), report = JSON.parse(out);
  assert.deepEqual([code, report.errors, report.languages[0].findings[0].id, report.languages[0].heard], [1, 1, 'c', { formal: 1, informal: 2 }]);
  assert.equal(p.has('say-it-native.json'), false);
});

test('a wrong language code is refused, never reported as clean', () => {
  const files = { 'i18n/en.json': { a: 'Your file' }, 'i18n/de-DE.json': { a: 'Deine Datei' } };
  for (const command of ['check', 'read', 'todo']) {
    const { code, out } = project(files).run(command, 'de');
    assert.equal(code, 2, command); assert.match(out, /Did you mean de-DE/);
  }
  assert.match(project(files).run('check', 'fr').out, /Languages in this project: de-DE/);
  assert.equal(project(files).run('todo', 'fr').code, 0);   // a new language is fine
});

test('one thing with two names', () => {
  const de = ['Folge laden', 'Folge teilen', 'Neue Folge', 'Folge hören', 'Episode bewerten', 'Letzte Episode'], en = ['Load episode', 'Share episode', 'New episode', 'Hear episode', 'Rate episode', 'Latest episode'];
  const pairs = (target) => en.map((source, i) => ({ id: `k${i}`, source, target: target[i] }));
  const options = { locale: 'de', style: 'icu' };
  assert.match(drift(pairs(de), options)[0]?.say ?? '', /"episode" looks translated two ways: "Folge" in 4 .* and "Episode" in 2/);
  assert.deepEqual(drift(pairs(de.map((t) => t.replace('Episode', 'Folge'))), options), []);
  assert.deepEqual(drift(pairs(de), { ...options, known: ['episode'] }), []);
});

test('read shows pairs and nothing about the first translator', () => {
  const p = project({ 'l10n/app_en.arb': EN, 'l10n/app_de.arb': { hello: 'Hallo {name}' }, 'say-it-native.json': passport({ de: { address: 'informal' } }) });
  assert.deepEqual(JSON.parse(p.run('read', 'de').out).texts, [{ key: 'hello', source: 'Hello {name}', translation: 'Hallo {name}', description: 'Greeting' }]);
});

test('the sample app is clean', () => {
  const r = spawnSync(process.execPath, [join(root, 'say-it-native.mjs'), 'check', '--strict', '--root', join(root, 'examples/larkcast')], { encoding: 'utf8' });
  assert.equal(r.status, 0, r.stdout);
});

test('the name of the app is not a forgotten translation', () => {
  const p = project({ 'l10n/app_en.arb': { appTitle: 'Larkcast', tab: 'Queue' }, 'l10n/app_de.arb': { appTitle: 'Larkcast', tab: 'Queue' } });
  const { out } = p.run('check', 'de');
  assert.doesNotMatch(out, /appTitle/);
  assert.match(out, /tab  \(leftover\)/);
});

test('every installer can read the head of SKILL.md', () => {
  const head = readFileSync(join(root, 'SKILL.md'), 'utf8').match(/^---\n([\s\S]*?)\n---\n/)[1].split('\n').map((line) => line.match(/^([a-z]+): (.+)$/));
  assert.deepEqual(head.map((m) => m?.[1]), ['name', 'description', 'license']);
  for (const [, , value] of head) assert.doesNotMatch(value, /: | #|^["'[{>|*&!%@`]/); // strict YAML refuses these in plain text
  assert.ok(head[1][2].length <= 1024);
});
