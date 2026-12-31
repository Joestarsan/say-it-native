#!/usr/bin/env node
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { COMMON, drift, singular } from './src/drift.mjs';
import { draft, judgeAll, keysFor, loadLanguage, LOCK, open, PASSPORT, Problem, remember, saveLock, textsOf, todo, tone, unitOf, units, write } from './src/project.mjs';
import { maxFor, neededForms } from './src/rules.mjs';
import { ADDRESS, base } from './src/address.mjs';
import { find, partsOf, variants, words } from './src/text.mjs';

const HELP = `say-it-native <command> [options]     run it in the project folder, or add --root <folder>

  init                 look at the project and draft the passport (${PASSPORT})
  todo <lang>          what is missing or outdated, in batches, with the rules for this language
  apply <lang> <file>  check a batch of translations, write it only if every text passes
  read <lang>          source and translation side by side, for the second reader
  check [lang]         check every translation file, change nothing

  --limit 40           size of a batch for "todo" and "read", findings per rule for "check"
  --from 0             where a "read" batch starts
  --source en          the source language, when there is no passport yet
  --json               machine-readable answer for "check" and "apply"
  --strict             warnings fail "check" too

A batch is a JSON file: {"key": "translation"} or [{"key": "...", "text": "...", "why": "..."}].
Exit code: 0 fine, 1 something to repair, 2 wrong usage.`;

const stop = (text, code = 2) => { console.error(text); process.exit(code); };
let opt, args;
try {
  ({ values: opt, positionals: args } = parseArgs({ allowPositionals: true, options: {
    root: { type: 'string', default: '.' }, source: { type: 'string' }, limit: { type: 'string' }, from: { type: 'string', default: '0' },
    json: { type: 'boolean' }, strict: { type: 'boolean' }, help: { type: 'boolean', short: 'h' },
  } }));
} catch (error) { stop(`${error.message}\n\n${HELP}`); }
const [command, lang, input] = args, root = resolve(opt.root), print = (data) => console.log(JSON.stringify(data, null, 2));
const limit = opt.limit === undefined ? 40 : Number(opt.limit);
if (!Number.isInteger(limit) || limit < 1 || !Number.isInteger(+opt.from)) stop('--limit and --from must be whole numbers');

function show(found, texts, perRule = Infinity) {
  const seen = {};
  for (const { id, rule, level, say } of found) {
    seen[rule] = (seen[rule] ?? 0) + 1;
    if (seen[rule] > perRule) continue;
    console.log(`${level === 'error' ? 'error' : 'warn '}  ${id ?? ''}  (${rule})`);
    if (typeof texts.get(id) === 'string') console.log(`       "${texts.get(id).replaceAll('\n', '\\n')}"`);
    console.log(`       ${say}`);
  }
  for (const [rule, n] of Object.entries(seen)) if (n > perRule) console.log(`       and ${n - perRule} more (${rule}), add --limit ${n} to see them`);
}

const commands = {
  init() {
    if (existsSync(join(root, PASSPORT))) stop(`${PASSPORT} is already here. Edit it, or remove it to start again.`);
    const project = open(root, { source: opt.source }), passport = draft(project);
    writeFileSync(join(root, PASSPORT), `${JSON.stringify(passport, null, 2)}\n`);
    // What is translated now counts as up to date, so only later changes of the source are "outdated".
    for (const l of project.languages) {
      const left = new Set(todo(project, l).map((t) => t.unit.id));
      remember(project, l, [...units(project).keys()].filter((id) => !left.has(id)));
    }
    saveLock(project);
    const count = new Map();
    for (const unit of units(project).values()) {
      let list = [];
      try { list = unit.texts.flatMap((t) => variants(partsOf(t, passport.style, project.quotes))).flatMap((v) => words(v.text)); } catch { /* a broken source text is reported by "check" */ }
      for (const w of new Set(list.map((x) => singular(x.word.toLowerCase())))) if (w.length > 3 && !COMMON.has(w)) count.set(w, (count.get(w) ?? 0) + 1);
    }
    console.log(`Wrote ${PASSPORT} and ${LOCK}. ${units(project).size} texts in "${passport.source}", format: ${passport.style}, files: ${passport.files.join(', ')}\n`);
    for (const l of project.languages) {
      const heard = tone(project, l), left = todo(project, l).length;
      console.log(`${l.padEnd(6)} ${left} to translate. ${heard ? `Speaks formally in ${heard.formal} texts, informally in ${heard.informal}` : 'No word list for formal and informal yet, write one in "breach"'}`);
    }
    console.log(`\nWords that repeat, candidates for the glossary: ${[...count].filter(([, n]) => n > 2).sort((a, b) => b[1] - a[1]).slice(0, 25).map(([w, n]) => `${w} (${n})`).join(', ') || 'none'}`);
    console.log('\nFill in "about", "address" and "glossary", show the passport to a person, then set "confirmed" to true.');
  },

  todo() {
    if (!lang) stop('Which language? say-it-native todo de');
    const project = open(root, { lang }), { passport } = project, language = passport.languages[lang] ?? {}, work = todo(project, lang), batch = work.slice(0, limit);
    const source = batch.map(({ unit }) => words(unit.texts.join(' . ')));
    const glossary = Object.fromEntries(Object.entries(language.glossary ?? {}).filter(([term]) => source.some((w) => find(w, [`${term}*`]))));
    const plural = batch.some(({ unit }) => unit.stem || /,\s*plural\s*,/.test(unit.texts[0]));
    print({
      language: lang, left: work.length, inThisBatch: batch.length, about: passport.about || undefined,
      address: language.address ?? 'not decided, ask before you translate', glossary, keep: passport.keep, note: language.note,
      plural: plural ? { needed: neededForms(lang), remember: 'the number placeholder goes into every branch that speaks for more than one number' } : undefined,
      texts: batch.map(({ unit, keys, why, old }) => ({
        key: unit.stem ? undefined : unit.id, write: unit.stem ? keys : undefined, source: unit.stem ? unit.source : unit.texts[0],
        description: unit.entry.meta?.description, max: maxFor(unit.id, passport, language) ?? undefined,
        why: why === 'missing' ? undefined : why, now: why !== 'missing' || Object.keys(old).length ? old : undefined,
      })),
    });
  },

  read() {
    if (!lang) stop('Which language? say-it-native read de');
    const project = open(root, { lang, existing: true }), texts = textsOf(loadLanguage(project, lang)), language = project.passport.languages[lang] ?? {};
    const rows = [...units(project).values()].flatMap((unit) => keysFor(unit, lang).filter((key) => texts.has(key)).map((key) => ({
      key, source: unit.source?.[key.slice(unit.stem.length)] ?? unit.source?.other ?? unit.texts[0], translation: texts.get(key), description: unit.entry.meta?.description,
    })));
    print({ language: lang, about: project.passport.about || undefined, address: language.address ?? undefined, from: +opt.from, total: rows.length, texts: rows.slice(+opt.from, +opt.from + limit) });
  },

  apply() {
    if (!lang || !input) stop('say-it-native apply de batch.json');
    const project = open(root, { lang });
    if (project.draft) stop(`There is no ${PASSPORT} yet. Run "say-it-native init" first.`);
    if (project.passport.confirmed !== true) stop(`${PASSPORT} is still a draft. Show it to the person you work for, then set "confirmed" to true.`);
    let batch;
    try { batch = JSON.parse(readFileSync(input, 'utf8').replace(/^\ufeff/, '')); } catch (error) { stop(`${input}: ${error.message}`); }
    const texts = new Map(Array.isArray(batch) ? batch.map((x) => [x?.key, x?.text]) : Object.entries(batch ?? {}));
    if (!texts.size) stop(`${input} is empty`);
    const all = units(project), found = [];
    for (const [key, text] of texts) {
      const unit = typeof key === 'string' ? unitOf(all, key) : undefined;
      if (!unit || (unit.stem && !unit.source[key.slice(unit.stem.length)] && !keysFor(unit, lang).includes(key))) found.push({ id: String(key), rule: 'key', level: 'error', say: 'there is no such key in the source' });
      else if (typeof text !== 'string') found.push({ id: key, rule: 'key', level: 'error', say: 'the translation must be a text' });
    }
    const old = textsOf(loadLanguage(project, lang)), after = found.length ? new Map() : new Map([...old, ...texts]);
    if (!found.length) {
      // Sisters of a changed plural form are judged together with it.
      const only = new Set([...texts.keys()].flatMap((key) => { const unit = unitOf(all, key); return unit.stem ? keysFor(unit, lang) : [key]; }));
      found.push(...judgeAll(project, lang, after, { only, strict: true }));
    }
    const errors = found.filter((f) => f.level === 'error'), bad = new Set(errors.map((f) => f.id)).size;
    const files = errors.length ? [] : write(project, lang, texts);
    if (!errors.length) {
      const done = new Set([...texts.keys()].map((key) => unitOf(all, key).id));
      remember(project, lang, [...done].filter((id) => keysFor(all.get(id), lang).every((key) => after.get(key)?.trim())));
      saveLock(project);
    }
    if (opt.json) print({ ok: !errors.length, texts: texts.size, failed: bad, written: files, findings: found });
    else {
      show(found, texts);
      console.log(errors.length ? `\n${bad} of ${texts.size} need repair. Nothing was written. Fix them and send the whole batch again.`
        : `${found.length ? '\n' : ''}${texts.size} texts passed and are written to ${files.join(', ')}. Left for ${lang}: ${todo(open(root, { lang }), lang).length}`);
    }
    process.exitCode = errors.length ? 1 : 0;
  },

  check() {
    const project = open(root, { source: opt.source, lang, existing: true }), { passport } = project, report = [];
    for (const l of project.languages) {
      const loaded = loadLanguage(project, l), texts = textsOf(loaded), language = { ...passport.languages[l] };
      // Without a passport the majority decides, and everybody else is the exception.
      const heard = tone(project, l);
      if (project.draft && heard && heard.formal !== heard.informal) language.address = heard.formal > heard.informal ? 'formal' : 'informal';
      passport.languages[l] = language;
      const all = units(project), found = judgeAll(project, l, texts);
      const pairs = [...all.values()].flatMap((u) => { const key = u.stem ? `${u.stem}other` : u.id; return texts.has(key) ? [{ id: u.id, source: u.texts.at(-1), target: texts.get(key) }] : []; });
      if (base(passport.source) === 'en') found.push(...drift(pairs, { locale: l, style: passport.style, quotes: project.quotes, known: Object.keys(language.glossary ?? {}), keep: passport.keep ?? [] }));
      const left = todo(project, l);
      report.push({ language: l, texts: texts.size, missing: left.filter((t) => t.why === 'missing').length, outdated: left.filter((t) => t.why !== 'missing').length,
        address: language.address ?? null, heard, unknown: [...texts.keys()].filter((key) => !unitOf(all, key)).length, findings: found, shown: texts });
    }
    const errors = report.flatMap((r) => r.findings).filter((f) => f.level === 'error').length, warnings = report.flatMap((r) => r.findings).length - errors;
    if (opt.json) print({ ok: !errors, errors, warnings, passport: !project.draft, languages: report.map(({ shown, ...r }) => r) });
    else {
      if (project.draft) console.log(`No ${PASSPORT} here, so the tone of every language is guessed from the majority of its texts.\n`);
      for (const r of report) {
        console.log(`== ${r.language}: ${r.texts} texts, ${r.missing} missing, ${r.outdated} outdated${r.heard ? `, formal in ${r.heard.formal}, informal in ${r.heard.informal}` : ''}${r.unknown ? `, ${r.unknown} keys that the source does not have` : ''}`);
        if (!ADDRESS[base(r.language)] && !passport.languages[r.language]?.breach?.length) console.log('       the tone is not checked: there is no word list for this language, write one in "breach"');
        show(r.findings, r.shown, opt.limit === undefined ? 5 : limit);
        console.log('');
      }
      console.log(`${report.length} languages: ${errors} errors, ${warnings} warnings`);
    }
    process.exitCode = errors || (opt.strict && warnings) ? 1 : 0;
  },
};

if (opt.help || !command) { console.log(HELP); process.exit(command || opt.help ? 0 : 2); }
if (!Object.hasOwn(commands, command)) stop(`unknown command "${command}"\n\n${HELP}`);
try { commands[command](); } catch (error) { if (error instanceof Problem) stop(error.message); throw error; }
