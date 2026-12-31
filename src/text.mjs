// What the reader sees: a message is opened into its variants (one per plural or select branch),
// placeholders become a blank, and the rest is cut into words.
import { parse, IcuError } from './plural/icu.mjs';

export const BLANK = '\ufffc';   // stands for a value that comes from the program
const CHOICE = /\{\s*[\w.]+\s*,\s*(plural|selectordinal|select)\s*,/;
const LIMIT = 80;

// style: 'flutter' | 'icu' | 'i18next'. Throws IcuError when a plural or select is broken.
export function partsOf(text, style, quotes = false) {
  if (style === 'i18next') return split(text, /\{\{-?\s*([^{},\s]+)[^{}]*\}\}|(\$t\([^)]*\))/g);
  try {
    return parse(text, style === 'flutter' ? { quotes: quotes ? 'flutter' : false, hash: false } : {});
  } catch (error) {
    if (!(error instanceof IcuError) || CHOICE.test(text)) throw error;
    return split(text, /\{([^{}\s]+)\}/g);   // a plain text that is not ICU, for example with a lonely brace
  }
}

function split(text, pattern) {
  const parts = [];
  let from = 0;
  for (const m of text.matchAll(pattern)) {
    if (m.index > from) parts.push(text.slice(from, m.index));
    parts.push({ arg: m[1] ?? m[2] });
    from = m.index + m[0].length;
  }
  if (from < text.length) parts.push(text.slice(from));
  return parts;
}

// [{text, args, branch}]: every way the message can come out. `count` is remembered as the number of its plural.
export function variants(parts, number = null) {
  let out = [{ text: '', args: [], branch: '' }];
  const add = (tails) => {
    const pairs = out.length * tails.length > LIMIT ? out.map((head) => [head, tails.at(-1)]) : out.flatMap((head) => tails.map((tail) => [head, tail]));
    out = pairs.map(([a, b]) => ({ text: a.text + b.text, args: [...a.args, ...b.args], branch: [a.branch, b.branch].filter(Boolean).join('/') }));
  };
  for (const part of parts) {
    if (typeof part === 'string') add([{ text: part, args: [], branch: '' }]);
    else if (part.hash) add([{ text: BLANK, args: [number], branch: '' }]);
    else if (!part.branches) add([{ text: BLANK, args: [part.arg], branch: '' }]);
    else {
      add(part.branches.flatMap((b) => variants(b.parts, part.type === 'select' ? number : part.arg)
        .map((v) => ({ ...v, branch: [b.key, v.branch].filter(Boolean).join('/') }))));
    }
  }
  return out;
}

export const choices = (parts) => parts.flatMap((p) => (p.branches ? [p.arg, ...p.branches.flatMap((b) => choices(b.parts))] : []));

const TAG = /<\/?([A-Za-z][\w-]*|\d+)(?:\s[^<>]*)?\/?>/g;
export const tags = (text) => [...text.matchAll(TAG)].map((m) => m[0].replace(/\s[^<>]*?(\/?)>$/, '$1>'));

// Printf tokens (%s, %1$d, %@) are taken seriously only when the source has them: "100 %de" is Turkish, not a token.
export const printf = (text) => text.match(/%(?:\d+\$)?(?:\.\d+)?(?:ll?|h|z)?[@sdiufx](?![\p{L}])/gu) ?? [];

// Leaves only what a person reads as language: no tags, links, addresses, file names, code.
export function prose(text) {
  return text.replace(TAG, ' ').replace(/`[^`]*`/g, ' ').replace(/\b[a-z][a-z+]*:\/\/\S+/gi, ' ')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, ' ').replace(/\b(?:[\w-]+\.)+(?:com|org|net|io|app|dev|ai|json|txt|pdf|zip|md|csv|ya?ml|html?|js|ts|py|sh)\b/gi, ' ')
    .replace(/%(?:\d+\$)?[@sd](?!\p{L})/gu, BLANK).replace(/&[a-z]+;/gi, ' ');
}

const WORD = /[\p{L}\p{M}]+(?:[-'’‑][\p{L}\p{M}]+)*/gu;
// [{word, first}]: `first` is true where a sentence begins and a capital letter proves nothing.
export function words(text) {
  const clean = prose(text.normalize('NFC')), out = [];
  for (const m of clean.matchAll(WORD)) {
    const before = clean[m.index - 1] ?? ' ', after = clean[m.index + m[0].length] ?? ' ';
    if (/[/\\_=@#$~\p{Nd}]/u.test(before) || /[/\\_=@#]/.test(after) || (before === '-' && clean[m.index - 2] === '-')) continue;   // paths, options, 5px
    const lead = clean.slice(0, m.index).replace(/[\s\p{Extended_Pictographic}\ufe0f]+$/u, '');
    out.push({ word: m[0], first: lead === '' || /[.!?:;…•·|\n"“”„«»‚‘'()[\]¿¡–—*-]$/u.test(lead) || /\n\s*$/.test(clean.slice(0, m.index)) });
  }
  return out;
}

// Numbers as plain digits: "1,000", "1.000" and "1 000" are the same number, so are Arabic and Latin digits.
// [{value, name}]: `name` is true for digits inside a name, like 2FA, A2A, Qwen3 or SHA-256.
export function numbers(text) {
  const clean = prose(text).replace(/(?<=(?<!\p{Nd})\p{Nd}{1,3}(?:[\u0020\u00a0\u202f]?\p{Nd}{3})*)[\u0020\u00a0\u202f](?=\p{Nd}{3}(?!\p{Nd}))/gu, '');
  return [...clean.matchAll(/\p{Nd}+(?:[.,'’٬٫]\p{Nd}+)*/gu)].flatMap((m) => {
    const name = /(\p{L}[-_]?|_)$/u.test(clean.slice(0, m.index)) || /^(?!(?:x|s|ms|h|min|m|km|px|k|K|M|[KMGT]i?B|am|pm|AM|PM|st|nd|rd|th|er|e)(?!\p{L}|\p{Nd}))[-_]?\p{L}/u.test(clean.slice(m.index + m[0].length));
    const groups = m[0].split(/[.,'’٬٫]/), one = groups.length < 3 || groups.slice(1, -1).every((g) => g.length === 3);
    // 1,000,000 is one number, the date 28.05.2025 is three.
    return (one ? [groups.join('')] : groups).map((g) => ({ value: [...g].map(digit).join('').replace(/^0+(?=\d)/, ''), name }));
  });
}
function digit(char) {
  if (char <= '9') return char;
  let code = char.codePointAt(0), start = code;
  while (code - start < 9 && /\p{Nd}/u.test(String.fromCodePoint(start - 1))) start--;   // digits of a script stand in a row from 0 to 9
  return String((code - start) % 10);
}

const letters = new Intl.Segmenter('en', { granularity: 'grapheme' });
export const width = (text) => [...letters.segment(text)].length;

// A marker is a word or a phrase. "Folge*" any ending, "*vous" any beginning, "^*ите" only as the first word
// of a sentence, "!сайте" never counts. A capital letter in the marker must be a capital in the text.
const compiled = new Map();
function compile(marker) {
  if (!compiled.has(marker)) {
    const [, flags, body] = marker.normalize('NFC').match(/^([!^]*)(.*)$/);
    const escape = (word) => word.replace(/[.+?^${}()|[\]\\]/g, '\\$&').replace(/\*/g, "[\\p{L}\\p{M}'’-]*");
    compiled.set(marker, {
      not: flags.includes('!'), start: flags.includes('^'), capital: /^\p{Lu}/u.test(body),
      words: body.trim().split(/\s+/).map((word) => new RegExp(`^${escape(word)}$`, /\p{Lu}/u.test(word) ? 'u' : 'iu')),
    });
  }
  return compiled.get(marker);
}

// Finds the first marker in the words. With `strictCapital`, a capital marker does not count at the start of a
// sentence, unless it asks for exactly that place with "^".
export function find(list, markers, { strictCapital = false } = {}) {
  const rules = markers.map(compile), not = rules.filter((r) => r.not), yes = rules.filter((r) => !r.not);
  for (let i = 0; i < list.length; i++) {
    if (not.some((r) => r.words[0].test(list[i].word))) continue;
    for (const rule of yes) {
      if (rule.start && !list[i].first) continue;
      if (strictCapital && rule.capital && list[i].first && !rule.start) continue;
      if (rule.words.every((re, k) => list[i + k] && re.test(list[i + k].word))) return list.slice(i, i + rule.words.length).map((w) => w.word).join(' ');
    }
  }
  return null;
}
