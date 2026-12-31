// Copied from plural21 (https://github.com/Joestarsan/plural21), src/formats.mjs, version 0.1.0. Fix bugs there first, then copy again.
// Reads translation files and hands every plural to the checker in one shape.
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { basename, dirname, extname, join, sep } from 'node:path';
import { parse, pluralsIn, prints, elsewhere, render, IcuError } from './icu.mjs';
import { checkPlural } from './check.mjs';

const SKIP = new Set(['node_modules', '.git', 'build', 'dist', '.dart_tool', 'Pods', '.next', 'vendor', '.venv', 'DerivedData']);
const LOCALE = /^[a-z]{2,3}([-_][A-Za-z0-9]{2,8})*$/;
const HAS_PLURAL = /\{\s*[\w.]+\s*,\s*(plural|selectordinal)\s*,/;
const ICU_IN_I18NEXT = /\{\{\s*[\w.]+\s*,\s*(plural|selectordinal)\s*,/;
const I18NEXT = /^(.+?)_(?:(ordinal)_)?(zero|one|two|few|many|other)$/;
const APPLE_INT = /%(?:\d+\$)?(?:arg|[-+ 0#']*\d*(?:hh|h|ll|l|q|z|t|j)?[diu])/g;

export function isLocale(name) {
  if (!LOCALE.test(name)) return false;
  try { return Intl.PluralRules.supportedLocalesOf(name.replace(/_/g, '-')).length > 0; } catch { return false; }
}

// app_ru.arb, intl_pt_BR.arb, ru.arb. "app" could be a language code too, so the part after "_" goes first.
function localeInName(name) {
  const tails = [...name.matchAll(/_/g)].map((m) => name.slice(m.index + 1));
  return [...tails, name].find(isLocale) ?? null;
}

export function findFiles(paths) {
  const out = [];
  const visit = (path) => {
    if (!statSync(path).isDirectory()) { out.push(path); return; }
    for (const name of readdirSync(path).sort()) {
      if (SKIP.has(name)) continue;
      const child = join(path, name);
      if (statSync(child, { throwIfNoEntry: false })?.isDirectory()) visit(child);
      else if (['.arb', '.xcstrings', '.json'].includes(extname(name))) out.push(child);
    }
  };
  paths.forEach(visit);
  return [...new Set(out)];
}

function flutterEscaping(file) {
  for (let dir = dirname(file), up = 0; up < 8; dir = dirname(dir), up++) {
    if (existsSync(join(dir, 'l10n.yaml'))) return /^\s*use-escaping:\s*true/m.test(readFileSync(join(dir, 'l10n.yaml'), 'utf8'));
    if (dir === dirname(dir)) break;
  }
  return false;
}

// → {format, locale, group, entries: Map(key → {plurals, text, error}), raw}
export function readFile(file) {
  const raw = readFileSync(file, 'utf8'), ext = extname(file);
  let data;
  try { data = JSON.parse(raw.replace(/^\uFEFF/, '')); } catch (error) {
    if (ext === '.json') return [];
    return [{ file, raw, broken: `not valid JSON: ${error.message}`, entries: new Map() }];
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return [];
  if (ext === '.xcstrings') return readCatalog(file, raw, data);
  if (ext === '.arb') {
    const locale = data['@@locale'] ?? localeInName(basename(file, '.arb'));
    if (!locale) return raw.includes('plural') ? [{ file, raw, skipped: 'no @@locale and no language in the file name', entries: new Map() }] : [];
    if (!isLocale(String(locale))) return [{ file, raw, skipped: `no plural rules for the language "${locale}"`, entries: new Map() }];
    const quotes = flutterEscaping(file) ? 'flutter' : false;
    const entries = new Map(Object.entries(data).filter(([k, v]) => k[0] !== '@' && typeof v === 'string').map(([k, v]) => [k, icuEntry(v, 'flutter', { quotes, hash: false })]));
    return [{ file, raw, locale, group: dirname(file), entries }];
  }
  const path = file.split(sep), name = basename(file, '.json');
  const at = isLocale(name) ? path.length - 1 : path.findLastIndex((p, i) => i < path.length - 1 && isLocale(p));
  if (at < 0) return [];
  const locale = at === path.length - 1 ? name : path[at];
  const flat = new Map();
  const walk = (node, prefix) => { for (const [k, v] of Object.entries(node)) { if (typeof v === 'string') flat.set(prefix + k, v); else if (v && typeof v === 'object') walk(v, `${prefix}${k}.`); } };
  walk(data, '');
  const entries = new Map();
  for (const [key, text] of flat) {
    if (ICU_IN_I18NEXT.test(text)) { entries.set(key, { text, plurals: [], error: 'i18next cannot read a plural inside {{ }} and prints the leftovers, "5 files5}". Split it into key_one and key_other' }); continue; }
    if (HAS_PLURAL.test(text)) { entries.set(key, icuEntry(text, 'icu', {})); continue; }
    const m = key.match(I18NEXT);
    if (!m || !flat.has(key.replace(/_(zero|one|two|few|many|other)$/, '_other'))) { entries.set(key, plainEntry(text)); continue; }
    const id = `${m[1]}_${m[2] ? 'ordinal_' : ''}*`;   // file_one, file_few, file_other → file_*
    if (!entries.has(id)) entries.set(id, { plurals: [{ runtime: 'i18next', ordinal: !!m[2], counter: '{{count}}', arg: 'count', forms: [] }] });
    entries.get(id).plurals[0].forms.push({ key: m[3], prints: /\{\{\s*count\b/.test(text), render: (n) => text.replace(/\{\{\s*count\b[^}]*\}\}/g, n) });
  }
  return [{ file, raw, locale, group: path.map((p, i) => (i === at ? '*' : p)).join(sep), entries }];
}

// Text without a plural. If it is not ICU at all ("Hi {{name}}"), there is nothing to compare.
function plainEntry(text) {
  try { return { text, parts: parse(text), plurals: [] }; } catch { return { text, plurals: [] }; }
}

function icuEntry(text, runtime, options) {
  let parts;
  try { parts = parse(text, options); } catch (error) {
    // Only plurals are our business: "{}" in a plain text is somebody else's template.
    if (error instanceof IcuError) return { text, plurals: [], error: HAS_PLURAL.test(text) ? error.message : undefined };
    throw error;
  }
  return {
    text, parts,
    plurals: [...pluralsIn(parts)].map((p) => ({
      runtime, arg: p.arg, offset: p.offset, shown: elsewhere(parts, p), ordinal: p.type === 'selectordinal', counter: `{${p.arg}}`,
      forms: p.branches.map((b) => ({
        key: b.key, prints: prints(b.parts, p.arg), render: (n) => render(b.parts, p.arg, n),
        hash: runtime === 'flutter' && b.parts.some((x) => typeof x === 'string' && x.includes('#')),
      })),
    })),
  };
}

function readCatalog(file, raw, data) {
  const byLocale = new Map();
  for (const [key, item] of Object.entries(data.strings ?? {})) {
    for (const [locale, node] of Object.entries(item.localizations ?? {})) {
      const plurals = [];
      const visit = (part, arg) => {
        for (const [name, sub] of Object.entries(part?.substitutions ?? {})) visit(sub, name);
        for (const device of Object.values(part?.variations?.device ?? {})) visit(device, arg);
        const choice = part?.variations?.plural;
        if (!choice) return;
        const text = (form) => form?.stringUnit?.value ?? '';
        const ints = (value) => (value.match(APPLE_INT) ?? []).length;
        const most = ints(text(choice.other));
        plurals.push({
          runtime: 'zero', arg, counter: arg ? '%arg' : (text(choice.other).match(APPLE_INT)?.[0] ?? 'the number'),
          forms: Object.entries(choice).map(([form, value]) => ({
            key: form, prints: most > 0 && ints(text(value)) >= most, render: (n) => text(value).replace(APPLE_INT, n),
          })),
        });
      };
      visit(node, '');
      if (!byLocale.has(locale)) byLocale.set(locale, new Map());
      byLocale.get(locale).set(key, { plurals });
    }
  }
  return [...byLocale].map(([locale, entries]) => (isLocale(locale) ? { file, raw, locale, group: file, source: data.sourceLanguage, entries }
    : { file, raw, skipped: `no plural rules for the language "${locale}"`, entries: new Map() }));
}

export function checkFiles(paths, { source = 'en', ignore = [] } = {}) {
  const docs = findFiles(paths).flatMap(readFile), found = [];
  let plurals = 0;
  // Line of a key, or null when the same key stands in several places. Indexed once per file.
  const lines = new Map();
  const lineOf = (doc, key) => {
    if (!lines.has(doc.raw)) {
      const index = new Map();
      doc.raw.split('\n').forEach((line, i) => {
        const name = line.match(/^\s*("(?:[^"\\]|\\.)*")\s*:/)?.[1];
        if (name) index.set(name, index.has(name) ? null : i + 1);
      });
      lines.set(doc.raw, index);
    }
    const index = lines.get(doc.raw);
    return index.get(JSON.stringify(key)) ?? index.get(JSON.stringify(key.split('.').at(-1))) ?? null;
  };
  for (const doc of docs) {
    if (doc.broken || doc.skipped) {
      found.push({ file: doc.file, line: null, locale: null, key: null, level: doc.broken ? 'error' : 'warning', rule: doc.broken ? 'unreadable' : 'skipped-file', branch: null, n: null, shows: null, why: doc.broken ?? doc.skipped });
      continue;
    }
    const base = docs.find((d) => d !== doc && d.group === doc.group && d.locale === (doc.source ?? source));
    for (const [key, entry] of doc.entries) {
      if (ignore.includes(key)) continue;
      const at = { file: doc.file, locale: doc.locale, key };
      if (entry.error) { found.push({ ...at, line: lineOf(doc, key), level: 'error', rule: 'syntax', branch: null, n: null, shows: entry.text, why: entry.error }); continue; }
      const original = base?.entries.get(key);
      entry.plurals.forEach((plural, i) => {
        plurals++;
        const same = original?.plurals.filter((p) => p.arg === plural.arg) ?? [];
        const twin = same[i] ?? same[0];
        for (const issue of checkPlural({ ...plural, locale: doc.locale, source: plural.shown ? null : twin?.forms.find((f) => f.key === 'other') })) {
          const line = key.endsWith('_*') && issue.branch ? lineOf(doc, key.slice(0, -1) + issue.branch) : lineOf(doc, key);
          found.push({ ...at, line, ...issue });
        }
      });
      if (entry.parts && !entry.plurals.length) {
        const lost = original?.plurals.find((p) => p.forms.find((f) => f.key === 'other')?.prints && !prints(entry.parts, p.arg));
        if (lost) found.push({ ...at, line: lineOf(doc, key), level: 'error', rule: 'lost-count', branch: null, n: 5, shows: entry.text, why: `the source text shows ${lost.counter}, the translation has neither the plural nor the number` });
      }
    }
  }
  return { files: new Set(docs.map((d) => d.file)).size, locales: new Set(docs.map((d) => d.locale).filter(Boolean)).size, plurals, issues: found };
}
