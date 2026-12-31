// The project on disk: the passport, the translation files, and what is still to be done.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { basename, dirname, join, relative, sep } from 'node:path';
import { ADDRESS, base, breachWords } from './address.mjs';
import { findFiles, isLocale } from './plural/formats.mjs';
import { put, read, strings } from './json.mjs';
import { judge, neededForms } from './rules.mjs';
import { find, partsOf, variants, words } from './text.mjs';

export const PASSPORT = 'say-it-native.json';
export const LOCK = 'say-it-native.lock.json';
export class Problem extends Error {}

const FORM = /^(.+?)_(ordinal_)?(zero|one|two|few|many|other)$/;
const hash = (text) => createHash('sha256').update(text).digest('hex').slice(0, 10);
const slash = (path) => path.split(sep).join('/');
const json = (file) => { try { return JSON.parse(readFileSync(file, 'utf8')); } catch (error) { throw new Problem(`${file}: ${error.message}`); } };

// ---- where the files are

// lib/l10n/app_de.arb -> {lang: 'de', pattern: 'lib/l10n/app_{lang}.arb'}
function locate(path) {
  const parts = path.split('/'), name = parts.at(-1), ext = name.endsWith('.arb') ? '.arb' : '.json', stem = basename(name, ext);
  const tails = [...stem.matchAll(/[_.]/g)].map((m) => stem.slice(m.index + 1));
  const lang = isLocale(stem) ? stem : tails.find(isLocale) ?? parts.slice(0, -1).findLast(isLocale);
  if (!lang) return null;
  const file = stem === lang || tails.includes(lang) ? `${stem.slice(0, stem.length - lang.length)}{lang}${ext}` : name;
  return { lang, pattern: [...parts.slice(0, -1).map((p) => (p === lang ? '{lang}' : p)), file].join('/') };
}

function matcher(pattern) {
  let seen = false;
  const body = pattern.replace(/[.+?^$()|[\]\\]/g, '\\$&').replace('*', '(?<ns>.+)')
    .replace(/\{lang\}/g, () => (seen ? '\\k<lang>' : (seen = true, '(?<lang>[A-Za-z]{2,3}(?:[-_][A-Za-z0-9]+)*)')));
  return new RegExp(`^${body}$`);
}

function draftPatterns(files, source) {
  const groups = new Map();
  for (const file of files) {
    const at = locate(file);
    if (at) groups.set(at.pattern, (groups.get(at.pattern) ?? new Set()).add(at.lang));
  }
  const good = [...groups].filter(([, langs]) => langs.has(source)).map(([pattern]) => pattern);
  const out = new Set();
  for (const pattern of good) {
    // locales/{lang}/common.json and locales/{lang}/menu.json become locales/{lang}/*.json
    const [, head] = pattern.match(/^(.*\{lang\}\/)[^{}]+\.json$/) ?? [];
    out.add(head && good.filter((p) => p.startsWith(head)).length > 1 ? `${head}*.json` : pattern);
  }
  return [...out];
}

// ---- opening a project

export function open(root, { source, lang, existing = false } = {}) {
  const file = join(root, PASSPORT), draft = !existsSync(file);
  const files = findFiles([root]).map((f) => slash(relative(root, f))).filter((f) => /\.(arb|json)$/.test(f) && f !== PASSPORT && f !== LOCK);
  const passport = draft ? { source: source ?? guessSource(files), files: [], languages: {} } : json(file);
  passport.source ??= 'en'; passport.languages ??= {};
  if (draft) passport.files = draftPatterns(files, passport.source);
  passport.files = [passport.files ?? []].flat();
  if (!passport.files.length) throw new Problem(`no translation files found for the source language "${passport.source}". Name the files in ${PASSPORT}: {"source": "en", "files": ["locales/{lang}.json"]}`);

  // lang -> [{path, ns, pattern}]
  const found = new Map();
  for (const pattern of passport.files) {
    const re = matcher(pattern);
    for (const path of files) {
      const m = path.match(re)?.groups;
      if (!m || !isLocale(m.lang)) continue;
      const ns = m.ns ?? (passport.files.length > 1 ? pattern.replace(/\.(arb|json)$/, '').replace(/[/_.-]*\{lang\}[/_.-]*/g, '/').replace(/^\/|\/$/g, '') : '');
      if (!found.has(m.lang)) found.set(m.lang, []);
      if (!found.get(m.lang).some((f) => f.path === path)) found.get(m.lang).push({ path, ns, pattern });
    }
  }
  const project = { root, passport, draft, files: found, lock: existsSync(join(root, LOCK)) ? json(join(root, LOCK)) : { version: 1, languages: {} } };
  if (!found.has(passport.source)) throw new Problem(`no files for the source language "${passport.source}" match ${passport.files.join(', ')}`);
  project.source = load(project, passport.source);
  passport.style ??= guessStyle(project.source);
  project.quotes = passport.style === 'flutter' && usesEscaping(root);
  project.languages = [...new Set([...found.keys(), ...Object.keys(passport.languages)])].filter((l) => l !== passport.source && (!lang || l === lang)).sort();
  if (lang && !isLocale(lang)) throw new Problem(`"${lang}" is not a language code`);
  if (lang && lang === passport.source) throw new Problem(`"${lang}" is the source language`);
  if (lang && !project.languages.length) {
    // "de" in a project with "de-DE" is a typo, not a new language. Write it into the passport if you mean both.
    const others = [...found.keys()].filter((l) => l !== passport.source), near = others.filter((l) => base(l) === base(lang));
    if (existing || near.length) throw new Problem(`there are no "${lang}" files here. ${near.length ? `Did you mean ${near.join(' or ')}?` : `Languages in this project: ${others.sort().join(', ') || 'only the source'}`}`);
    project.languages = [lang];
  }
  return project;
}

const guessSource = (files) => { const langs = new Set(files.map((f) => locate(f)?.lang)); return ['en', 'en-US', 'en_US', 'en-GB', 'en_GB'].find((l) => langs.has(l)) ?? 'en'; };

function guessStyle(source) {
  if (source.files.some((f) => f.path.endsWith('.arb'))) return 'flutter';
  const all = [...source.strings.values()].map((s) => s.text);
  const icu = all.filter((t) => /\{\s*[\w.]+\s*,\s*(plural|select|selectordinal)\s*,/.test(t) && !t.includes('{{')).length;
  const braces = all.filter((t) => /\{\{\s*[\w.]+/.test(t)).length;   // an ICU project may still explain "{{y}}" to its users
  return braces > icu || (!icu && [...source.strings.keys()].some((id) => id.endsWith('_other'))) ? 'i18next' : 'icu';
}

function usesEscaping(root) {
  const file = join(root, 'l10n.yaml');
  return existsSync(file) && /^\s*use-escaping:\s*true/m.test(readFileSync(file, 'utf8'));
}

// {files: [{path, ns, raw, tree}], strings: Map(id -> {text, path, file, meta})}
function load(project, lang) {
  const out = { files: [], strings: new Map() };
  for (const { path, ns, pattern } of project.files.get(lang) ?? []) {
    const raw = readFileSync(join(project.root, path), 'utf8');
    let tree;
    try { tree = read(raw); } catch (error) { throw new Problem(`${path}: ${error.message}`); }
    const file = { path, ns, pattern, raw, tree };
    out.files.push(file);
    const metas = path.endsWith('.arb') ? JSON.parse(raw.replace(/^\ufeff/, '')) : {};
    for (const { path: keys, value } of strings(tree)) {
      if (keys[0][0] === '@' && path.endsWith('.arb')) continue;
      out.strings.set(idOf(ns, keys), { text: value, path: keys, file, meta: metas[`@${keys[0]}`] });
    }
  }
  return out;
}
const idOf = (ns, path) => (ns ? `${ns}:` : '') + path.join('.');

// ---- strings and their plural groups

// i18next keeps one message in several keys: files_one, files_other. A unit is what a translator does in one go.
export function units(project) {
  const out = new Map(), { strings: all } = project.source;
  for (const [id, entry] of all) {
    const m = project.passport.style === 'i18next' ? id.match(FORM) : null;
    if (!m || !all.has(`${m[1]}_${m[2] ?? ''}other`)) { out.set(id, { id, entry, texts: [entry.text] }); continue; }
    const group = `${m[1]}_${m[2] ?? ''}*`;
    if (!out.has(group)) out.set(group, { id: group, stem: `${m[1]}_${m[2] ?? ''}`, ordinal: !!m[2], entry: all.get(`${m[1]}_${m[2] ?? ''}other`), texts: [], source: {} });
    out.get(group).texts.push(entry.text);
    out.get(group).source[m[3]] = entry.text;
  }
  return out;
}

export const keysFor = (unit, lang) => (unit.stem ? Object.keys(neededForms(lang, unit.ordinal)).map((form) => unit.stem + form) : [unit.id]);
const translatable = (unit) => unit.texts.some((t) => /\p{L}/u.test(t));

// The unit a key belongs to, also for forms the source language does not have (files_few).
export function unitOf(all, key) {
  if (all.has(key)) return all.get(key);
  const m = key.match(FORM);
  return m ? all.get(`${m[1]}_${m[2] ?? ''}*`) : undefined;
}

// Judges every text of one language. `texts` is Map(key -> text).
export function judgeAll(project, lang, texts, { only, strict = false } = {}) {
  const all = units(project), { passport } = project, language = passport.languages[lang] ?? {}, out = [], groups = new Set();
  const common = { locale: lang, style: passport.style, passport, language, strict, quotes: project.quotes };
  for (const [key, text] of texts) {
    if (only && !only.has(key)) continue;
    const unit = unitOf(all, key);
    if (!unit) continue;
    out.push(...judge({ ...common, id: key, sources: unit.texts, text, meta: unit.entry.meta }));
    if (unit.stem) groups.add(unit);
  }
  for (const unit of groups) {
    const forms = ['zero', 'one', 'two', 'few', 'many', 'other'].filter((form) => texts.has(unit.stem + form)).map((form) => {
      const text = texts.get(unit.stem + form);
      return { key: form, prints: /\{\{\s*count\b/.test(text), render: (n) => text.replace(/\{\{\s*count\b[^}]*\}\}/g, n) };
    });
    const other = unit.source.other;
    const issues = judge({
      ...common, id: unit.id, sources: unit.texts, text: texts.get(`${unit.stem}other`) ?? '…',
      forms: { forms, runtime: 'i18next', ordinal: unit.ordinal, counter: '{{count}}', source: { prints: /\{\{\s*count\b/.test(other) } },
    });
    out.push(...issues.filter((i) => i.rule === 'plural'));
  }
  return out;
}

export const loadLanguage = load;
export const textsOf = (loaded) => new Map([...loaded.strings].map(([id, s]) => [id, s.text]));

// ---- what is left to translate

export function todo(project, lang) {
  const target = load(project, lang).strings, known = project.lock.languages[lang] ?? {}, out = [];
  for (const unit of units(project).values()) {
    if (!translatable(unit)) continue;
    const keys = keysFor(unit, lang), missing = keys.filter((key) => !target.get(key)?.text.trim());
    const stale = !missing.length && known[unit.id] && known[unit.id] !== hash(unit.texts.join('\n'));
    if (missing.length || stale) out.push({ unit, keys, why: missing.length ? 'missing' : 'the source text changed', old: Object.fromEntries(keys.filter((k) => target.has(k)).map((k) => [k, target.get(k).text])) });
  }
  return out;
}

export function remember(project, lang, unitIds) {
  const all = units(project), known = (project.lock.languages[lang] ??= {});
  for (const id of unitIds) known[id] = hash(all.get(id).texts.join('\n'));
  project.lock.languages[lang] = Object.fromEntries(Object.entries(known).sort(([a], [b]) => (a < b ? -1 : 1)));
}
export const saveLock = (project) => writeFileSync(join(project.root, LOCK), `${JSON.stringify(project.lock, null, 2)}\n`);

// ---- writing

export function write(project, lang, texts) {
  const all = units(project), changed = new Map(), loaded = load(project, lang);
  for (const [key, text] of texts) {
    const unit = unitOf(all, key), src = unit.entry.file;
    const path = unit.stem ? [...unit.entry.path.slice(0, -1), unit.entry.path.at(-1).replace(/other$/, key.match(FORM)[3])] : unit.entry.path;
    const name = src.pattern.replaceAll('{lang}', lang).replace('*', src.ns);
    if (!changed.has(name)) changed.set(name, loaded.files.find((f) => f.path === name)?.raw ?? (name.endsWith('.arb') ? `{\n  "@@locale": ${JSON.stringify(lang)}\n}\n` : '{}\n'));
    changed.set(name, put(changed.get(name), path, text, src.tree));
  }
  for (const [name, raw] of changed) {
    JSON.parse(raw.replace(/^\ufeff/, ''));   // never leave a broken file behind
    mkdirSync(dirname(join(project.root, name)), { recursive: true });
    writeFileSync(join(project.root, name), raw);
  }
  return [...changed.keys()];
}

// ---- the first passport

// Counts how the existing translation speaks to the reader.
export function tone(project, lang) {
  const count = { formal: 0, informal: 0 };
  if (!ADDRESS[base(lang)]) return null;
  for (const { text } of load(project, lang).strings.values()) {
    let list;
    try { list = variants(partsOf(text, project.passport.style, project.quotes)).map((v) => words(v.text)); } catch { continue; }
    for (const side of ['formal', 'informal']) {
      if (list.some((w) => find(w, breachWords(lang, { address: side === 'formal' ? 'informal' : 'formal' }), { strictCapital: true }))) count[side]++;
    }
  }
  return count;
}

export function draft(project) {
  const languages = {};
  for (const lang of project.languages) {
    const count = tone(project, lang);
    const address = !count || count.formal === count.informal ? null : count.formal > count.informal ? 'formal' : 'informal';
    languages[lang] = { address, ...(count ? {} : { breach: [] }), glossary: {} };
  }
  return { confirmed: false, source: project.passport.source, files: project.passport.files, style: project.passport.style, about: '', keep: [], maxLength: {}, languages };
}
