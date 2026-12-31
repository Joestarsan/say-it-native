// Copied from plural21 (https://github.com/Joestarsan/plural21), src/check.mjs, version 0.1.0. Fix bugs there first, then copy again.
// The idea: do not compare strings, run the plural for every number from 0 to 1000
// the way the real library picks a branch, and look at what the reader would see.
//
// A form is {key, prints, render(n)}: the branch name, whether it always prints the number, and its text.

const LIMIT = 1000;
const FLUTTER = { '=0': 'zero', '=1': 'one', '=2': 'two', 0: 'zero', 1: 'one', 2: 'two' };

// How each library turns a number into a branch name.
export const RUNTIMES = {
  // gen-l10n compiles =1 into `one`, so in Russian it also answers for 21. The last duplicate wins.
  flutter(forms, category) {
    const by = new Map(forms.map((f) => [FLUTTER[f.key] ?? f.key, f]));
    return (n) => by.get({ 0: 'zero', 1: 'one', 2: 'two' }[n]) ?? by.get(category(n)) ?? (category(n) === 'two' ? by.get('few') : undefined) ?? by.get('other');
  },
  // FormatJS, next-intl and other real ICU: =N is exact, then the category of the language.
  icu(forms, category, offset = 0) {
    const by = new Map(forms.map((f) => [f.key, f]));
    return (n) => by.get(`=${n}`) ?? by.get(category(Math.abs(n - offset))) ?? by.get('other');
  },
  // Xcode String Catalogs and i18next: `zero` means 0 in every language.
  zero(forms, category) {
    const by = new Map(forms.map((f) => [f.key, f]));
    return (n) => (n === 0 && by.get('zero')) || by.get(category(n)) || by.get('other');
  },
};
RUNTIMES.i18next = RUNTIMES.zero;

const rulesCache = new Map();
export function categoryOf(locale, ordinal = false) {
  const id = `${locale}|${ordinal}`;
  if (!rulesCache.has(id)) {
    const rules = new Intl.PluralRules(locale.replace(/_/g, '-'), { type: ordinal ? 'ordinal' : 'cardinal' });
    rulesCache.set(id, Array.from({ length: LIMIT + 1 }, (_, n) => rules.select(n)));
  }
  const table = rulesCache.get(id);
  return (n) => table[n] ?? 'other';
}

// Which numbers each category answers for. {one:[1,21,31,...], few:[2,3,4,22,...], ...}
export function table(locale, ordinal = false) {
  const category = categoryOf(locale, ordinal), out = {};
  for (let n = 0; n <= LIMIT; n++) (out[category(n)] ??= []).push(n);
  return out;
}

const some = (list) => list.slice(0, 3).join(', ') + (list.length > 3 ? ' and more' : '');
const digits = (text) => (text.replace(/\{+[^{}]*\}+|%\S+/g, '').match(/(?<![\d.,])\d+(?![\d.,]*\d)/g) ?? []).map(Number);

export function checkPlural({ forms, locale, runtime, ordinal = false, offset = 0, counter = '{count}', source }) {
  const issues = [];
  const add = (level, rule, form, n, why) => issues.push({ level, rule, branch: form?.key ?? null, n, shows: form ? form.render(n) : null, why });
  const other = forms.find((f) => f.key === 'other');
  if (!other) return [{ level: 'error', rule: 'no-other', branch: null, n: null, shows: null, why: 'there is no "other" branch' }];

  const category = categoryOf(locale, ordinal);
  const pick = RUNTIMES[runtime](forms, category, offset);
  const answers = new Map(forms.map((f) => [f, []]));
  const missing = new Map();
  for (let n = 0; n <= LIMIT; n++) {
    const form = pick(n), wanted = category(Math.max(0, n - offset));
    answers.get(form).push(n);
    if (form === other && wanted !== 'other' && !missing.has(wanted)) missing.set(wanted, n);
  }

  for (const form of forms) {
    const numbers = answers.get(form);
    if (form.prints || numbers.length < 2) continue;
    if (form.hash) { add('error', 'literal-hash', form, numbers[1], `Flutter prints # as it is, write ${counter}`); continue; }
    if (form === other) {
      if (source?.prints) add('error', 'lost-count', form, numbers.find((n) => n > 1), `the source text shows the number here, the translation does not`);
      continue;
    }
    const written = digits(form.render(' ')).find((d) => numbers.slice(0, 2).includes(d));
    if (!other.prints && written === undefined) continue;   // the number is not shown in this text at all
    const meant = written ?? (numbers.includes(1) ? 1 : numbers[0]);
    const wrong = numbers.filter((n) => n !== meant);
    // French, Portuguese, Hindi: the only wrong number is 0, and many texts are never shown for 0. Not worth a red build.
    const onlyZero = wrong.length === 1 && wrong[0] === 0;
    add(onlyZero ? 'warning' : 'error', onlyZero ? 'frozen-zero' : 'frozen-count', form, wrong[0],
      `"${form.key}" also answers for ${some(wrong)}, write ${counter} in it${onlyZero ? ' or add a text for zero' : ''}`);
  }
  if (missing.size) {
    const names = [...missing.keys()].map((name) => `"${name}"`).join(' and '), n = [...missing.values()][0];
    add('warning', 'missing-form', other, n, `${locale} also needs ${names}, without ${missing.size > 1 ? 'them' : 'it'} ${n} gets the wrong word form${runtime === 'i18next' ? ' (i18next 25 shows the fallback language or the bare key instead)' : ''}`);
  }
  return issues;
}
