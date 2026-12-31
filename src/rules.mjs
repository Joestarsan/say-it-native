// The rules for one string. Each one gets the same context and returns complaints: [{level, say}].
// `say` is written for the translator: what is wrong and what to do about it.
import { checkPlural, table } from './plural/check.mjs';
import { elsewhere, pluralsIn, prints, render, IcuError } from './plural/icu.mjs';
import { base, breachWords } from './address.mjs';
import { BLANK, choices, find, numbers, partsOf, printf, prose, tags, variants, width, words } from './text.mjs';

const error = (say) => ({ level: 'error', say });
const warning = (say) => ({ level: 'warning', say });
const list = (items) => [...new Set(items)].map((x) => `"${x}"`).join(', ');
const where = (variant) => (variant.branch ? ` in "${variant.branch}"` : '');
const uniq = (items) => [...new Map(items.map((x) => [x.say, x])).values()];
const every = (vs, pick) => pick(vs[0]).filter((x) => vs.every((v) => pick(v).includes(x)));

const ONES = { zero: '0', one: '1', two: '2', '=0': '0', '=1': '1', '=2': '2' };
const SPOKEN = 'zero one two three four five six seven eight nine ten eleven twelve'.split(' ');
// Languages with their own script: a Latin word from the source stands out there.
const NOT_LATIN = new Set('ar he fa ur hi bn ta te ml kn gu mr pa ne si th lo km my ka am ja zh ko ru uk be bg sr mk kk ky mn el hy tg'.split(' '));
// A text with one of these is a sentence, not the name of a product.
const SMALL_WORDS = new Set('a an the of to is are was be been has have had do does did not no in on at for from by with your you this that these it its and or if as can cannot could will may'.split(' '));
const STRONG_ENGLISH = new Set(['the', 'your', 'you', 'please', 'with', 'this', 'cannot']);

export const RULES = {
  // {name}, {{count}}, %s and <b> must all arrive, and nothing new may appear.
  placeholders({ from, to, sourceArgs, style }) {
    const out = [], known = new Set([...from.flatMap((v) => v.args), ...sourceArgs]);
    const needed = every(from, (v) => v.args).filter((arg) => !sourceArgs.includes(arg));   // the number itself is the plural rule's job
    const wrap = (arg) => (style === 'i18next' && arg[0] !== '$' ? `{{${arg}}}` : arg[0] === '$' ? arg : `{${arg}}`);
    for (const v of to) {
      const lost = needed.filter((arg) => !v.args.includes(arg)), made = v.args.filter((arg) => !known.has(arg));
      if (lost.length) out.push(error(`${list(lost.map(wrap))} is lost${where(v)}, put it back`));
      if (made.length) out.push(error(`${list(made.map(wrap))} does not exist in the source${where(v)}, the program will not fill it`));
      const tokens = printf(from.at(-1).text);
      if (tokens.length && String(tokens.toSorted()) !== String(printf(v.text).toSorted())) out.push(error(`the source has ${list(tokens)}, keep exactly these${where(v)}`));
      const want = every(from, (s) => tags(s.text)), got = tags(v.text), all = from.flatMap((s) => tags(s.text));
      const gone = want.filter((t) => !got.includes(t)), extra = got.filter((t) => !all.includes(t));
      if (gone.length || extra.length) out.push(error(`tags must stay as they are${where(v)}: ${gone.length ? `missing ${list(gone)}` : `unknown ${list(extra)}`}`));
    }
    return uniq(out);
  },

  // "Save 30 %" must not become "Save 50 %".
  digits({ from, to, english }) {
    const theirs = from.flatMap((v) => numbers(v.text).map((n) => n.value)), spoken = english ? from.flatMap((v) => words(v.text)).map((w) => w.word.toLowerCase()) : [];
    const known = new Set(theirs);
    SPOKEN.forEach((word, n) => { if (spoken.includes(word)) known.add(String(n)); });
    if (['a', 'an', 'single', 'once'].some((word) => spoken.includes(word))) known.add('1');
    for (const { text } of from) {
      for (const [, n, unit] of text.matchAll(/(\d+)\s?([KM])\b/gi)) known.add(String(n * (unit.toLowerCase() === 'k' ? 1e3 : 1e6)));   // 200K is 200,000
      for (const [, hour] of text.matchAll(/\b(\d{1,2})(?::\d\d)?\s?[ap]\.?m\b/gi)) [String((hour % 12) + 12), String(hour % 12), '0'].forEach((n) => known.add(n));   // 1 pm is 13:00
    }
    const out = [];
    for (const v of to) {
      const exact = v.branch.split('/').map((key) => ONES[key]);
      const made = numbers(v.text).filter((n) => !n.name).map((n) => n.value).filter((n) => !known.has(n) && !exact.includes(n));
      if (made.length) out.push(error(`the number ${made.join(', ')} is not in the source${where(v)}`));
    }
    const got = to.flatMap((v) => numbers(v.text).map((n) => n.value));
    for (const n of new Set(every(from, (v) => numbers(v.text).filter((x) => !x.name).map((x) => x.value)))) {
      if (got.includes(n) || (known.has(`${n}000`) && got.includes(`${n}000`)) || (known.has(String((n % 12) + 12)) && got.includes(String((n % 12) + 12)))) continue;
      // Up to twelve a number may turn into a word. "30" can not.
      out.push(+n > 12 ? error(`the number ${n} from the source is gone`) : warning(`the number ${n} from the source is gone, fine only if it became a word`));
    }
    return uniq(out);
  },

  // "1 file" for somebody who has 21. The work is done by plural21.
  plural({ parts, twin, locale, style, forms, strict }) {
    const found = [];
    const say = (issue) => `${issue.n !== null && issue.shows !== null ? `${issue.n} shows "${String(issue.shows).replaceAll(BLANK, '…')}": ` : ''}${issue.why}`;
    const level = (issue) => (issue.level === 'error' || (strict && issue.rule === 'missing-form') ? 'error' : 'warning');
    if (forms) found.push(...checkPlural({ ...forms, locale }));
    else {
      const theirs = twin ? [...pluralsIn(twin)] : [];
      for (const p of pluralsIn(parts)) {
        const sister = theirs.find((t) => t.arg === p.arg), other = sister?.branches.find((b) => b.key === 'other');
        // "{n, plural, other {# selected}}": the author wanted one text for all numbers.
        const single = sister?.branches.length === 1 && p.branches.length === 1;
        found.push(...checkPlural({
          locale, runtime: style, ordinal: p.type === 'selectordinal', offset: p.offset, counter: `{${p.arg}}`,
          source: other && !elsewhere(parts, p) ? { prints: prints(other.parts, p.arg) } : null,
          forms: p.branches.map((b) => ({
            key: b.key, prints: prints(b.parts, p.arg), render: (n) => render(b.parts, p.arg, n),
            hash: style === 'flutter' && b.parts.some((x) => typeof x === 'string' && x.includes('#')),
          })),
        }).filter((issue) => !single || issue.rule !== 'missing-form'));
      }
      for (const t of theirs) {
        const other = t.branches.find((b) => b.key === 'other');
        if (other && prints(other.parts, t.arg) && !choices(parts).includes(t.arg) && !prints(parts, t.arg)) found.push({ level: 'error', n: null, shows: null, why: `the source counts {${t.arg}}, the translation has neither the plural nor the number` });
      }
    }
    return found.map((issue) => ({ level: level(issue), say: say(issue) }));
  },

  // One app, one tone: no "Sie" next to "du".
  address({ to, from, language, locale, english }) {
    const said = english ? from.flatMap((v) => words(v.text)).map((w) => w.word.toLowerCase().split(/['’]/)[0]) : [];
    const you = said.some((w) => /^(you|your|yours|yourself)$/.test(w)) && !said.some((w) => /^(they|them|their|she|her)$/.test(w));
    const markers = breachWords(locale, language, you);
    const hit = to.map((v) => find(words(v.text), markers, { strictCapital: true })).find(Boolean);
    if (!hit) return [];
    return [error(language.address ? `"${hit}" breaks the ${language.address} address agreed for this language` : `"${hit}" is on the breach list of this language`)];
  },

  // A term from the passport must be translated with one of the agreed words.
  glossary({ from, to, language }) {
    const out = [], source = from.map((v) => words(v.text)), target = to.map((v) => words(v.text));
    for (const [term, allowed] of Object.entries(language.glossary ?? {})) {
      if (!allowed?.length || !source.some((w) => find(w, plurals(term)))) continue;
      if (!target.some((w) => find(w, allowed))) out.push(error(`"${term}" must be ${allowed.map((x) => `"${x}"`).join(' or ')} here`));
    }
    return out;
  },

  // Names from the `keep` list stay letter for letter.
  keep({ from, to, passport }) {
    return (passport.keep ?? []).filter((name) => every(from, (v) => (v.text.includes(name) ? [name] : [])).length && !to.every((v) => v.text.includes(name)))
      .map((name) => error(`"${name}" is on the keep list and must stay as it is`));
  },

  // English that nobody translated.
  leftover({ from, to, passport, language, locale, english }) {
    const keep = new Set([...(passport.keep ?? []), ...(language.keep ?? [])].flatMap((name) => name.toLowerCase().split(/\s+/)));
    const real = (text) => words(text).map((w) => w.word).filter((w) => w.length > 1 && !keep.has(w.toLowerCase()) && !/^\p{Lu}+$/u.test(w));
    const flat = (text) => prose(text).toLowerCase().replace(/[^\p{L}\p{Nd}]+/gu, ' ').trim();
    for (const v of to) {
      const left = real(v.text);
      if (left.length && from.some((s) => flat(s.text) === flat(v.text))) {
        const sentence = english ? left.length > 2 && left.some((w) => SMALL_WORDS.has(w.toLowerCase())) : left.length > 3;
        return [sentence ? error('still in the source language') : warning(`the same as the source${where(v)}. If that is right, add ${list(left)} to "keep" of this language`)];
      }
      if (NOT_LATIN.has(base(locale))) {
        const theirs = new Set(from.flatMap((s) => words(s.text)).map((w) => w.word));
        const latin = left.filter((w) => /^[a-z][a-z'’-]{2,}$/.test(w) && theirs.has(w));
        if (latin.length) return [error(`${list(latin)} is left in the source language`)];
      } else if (english && base(locale) !== 'en') {
        const hits = left.filter((w) => STRONG_ENGLISH.has(w.toLowerCase()));
        if (new Set(hits.map((w) => w.toLowerCase())).size > 1) return [error(`English is left in the text: ${list(hits)}`)];
      }
    }
    return [];
  },

  // The longest way the text can come out must fit its place.
  length({ to, max, meta, countArgs }) {
    if (!max) return [];
    const sample = (arg) => (countArgs.includes(arg) || arg === 'count' ? '21' : String(meta?.placeholders?.[arg]?.example ?? 'Example'));
    const long = to.map((v) => { let i = 0; return v.text.replaceAll(BLANK, () => sample(v.args[i++])); }).toSorted((a, b) => width(b) - width(a))[0];
    return width(long) > max ? [error(`"${long}" is ${width(long)} characters, the place has ${max}`)] : [];
  },
};

// "episode" in the glossary also covers "episodes" in the source.
function plurals(term) {
  if (term.includes('*')) return [term];
  return [term, `${term}s`, `${term}es`, ...(term.endsWith('y') ? [`${term.slice(0, -1)}ies`] : [])];
}

// Keys in the passport may use a star: "*Button". The language goes before the project.
const fits = (pattern, id) => new RegExp(`^${pattern.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*')}$`).test(id);
const settings = (name, id, passport, language) => [language[name], passport[name]].flatMap((map) => Object.entries(map ?? {})).filter(([pattern]) => fits(pattern, id)).map(([, value]) => value);
export const maxFor = (id, passport, language) => settings('maxLength', id, passport, language)[0] ?? null;

// Checks one translated text. `sources` are the texts it was made from: one, or every plural form of an i18next key.
export function judge({ id, sources, text, locale, style, passport, language = {}, meta, forms, strict = false, quotes = false }) {
  const ignored = new Set(settings('ignore', id, passport, language).flat());
  if (/(^|[._/:])app[._-]?(title|name)$/i.test(id)) ignored.add('leftover'); // the name of the app is the same everywhere
  const complain = (rule, found) => found.map((x) => ({ id, rule, ...x }));
  let parts, twins;
  try { twins = sources.map((s) => partsOf(s, style, quotes)); } catch { return complain('syntax', [warning('the source text itself is broken, fix it first')]); }
  if (style === 'i18next' && /\{\{\s*[\w.]+\s*,\s*(plural|selectordinal)\s*,/.test(text)) return complain('syntax', [error('i18next cannot read a plural inside {{ }}. Split it into key_one and key_other')]);
  try { parts = partsOf(text, style, quotes); } catch (problem) {
    if (!(problem instanceof IcuError)) throw problem;
    return complain('syntax', [error(`the message is broken: ${problem.message}`)]);
  }
  if (!text.trim() && sources.some((s) => s.trim())) return complain('syntax', [error('the translation is empty')]);
  const countArgs = [...new Set(twins.flatMap(choices))];
  const context = {
    from: twins.flatMap((t) => variants(t)), to: variants(parts), parts, twin: twins[0], locale, style, passport, language, meta, strict, countArgs, forms,
    sourceArgs: [...countArgs, ...(sources.length > 1 ? ['count'] : [])],
    english: base(passport.source ?? 'en') === 'en', max: maxFor(id, passport, language),
  };
  return Object.entries(RULES).filter(([rule]) => !ignored.has(rule) && !(rule === 'plural' && style === 'i18next' && !forms))
    .flatMap(([rule, check]) => complain(rule, check(context)));
}

// Which plural branches a language needs, with the numbers each one speaks for.
export function neededForms(locale, ordinal = false) {
  const out = Object.fromEntries(Object.entries(table(locale.replace(/_/g, '-'), ordinal)).map(([form, n]) => [form, n.slice(0, 5).join(', ') + (n.length > 5 ? ' ...' : '')]));
  return { ...out, other: out.other ?? 'fractions, and everything else' };
}
