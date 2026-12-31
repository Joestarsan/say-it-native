// One thing, two names: "episode" is "Folge" on one screen and "Episode" on the next.
// No dictionary: a word of the source is followed through all its translations. It is a guess, so it only warns.
import { base } from './address.mjs';
import { partsOf, variants, words } from './text.mjs';

const NO_SPACES = new Set(['zh', 'ja', 'th', 'lo', 'km', 'my']);
export const COMMON = new Set(`about after again all already also always and another any are because been before being below between both but can cannot could did does doing done each else even every few first for from get gets got had has have having here how into its just last least less let like made make many may maybe more most much must need needs new next not nothing now off once one only onto open other our out over own per please same set she should since some something soon still such sure than that the their them then there these they this those though through too two under until use used using very want was way were what when where whether which while who why will with within without would yes yet you your yours`.split(' '));

export const singular = (word) => (word.endsWith('ies') && word.length > 5 ? `${word.slice(0, -3)}y` : word.endsWith('s') && !word.endsWith('ss') && word.length > 4 ? word.slice(0, -1) : word);
// Endings change, the beginning stays. Accents go too: Polish "ó" turns into "o" inside one word.
const stem = (word) => word.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().slice(0, 4);

export function drift(pairs, { locale, style, quotes, known = [], keep = [] }) {
  if (NO_SPACES.has(base(locale))) return [];
  const bag = (text, pick) => { try { return new Set(variants(partsOf(text, style, quotes)).flatMap((v) => words(v.text)).flatMap((w) => w.word.split(/[-‑]/)).map(pick).filter(Boolean)); } catch { return new Set(); } };
  const skip = new Set([...known, ...keep].flatMap((t) => t.toLowerCase().split(/\s+/)).map(singular));
  const kept = new Set(keep.flatMap((t) => t.split(/\s+/)).map(stem));
  const seen = new Map();   // stem -> how often each real word stands for it
  const example = (s) => [...seen.get(s)].reduce((a, b) => (b[1] > a[1] ? b : a))[0];
  const rows = pairs.map(({ id, source, target }) => ({
    id,
    from: bag(source, (w) => { const s = singular(w.toLowerCase()); return s.length > 3 && !COMMON.has(s) ? s : null; }),
    to: bag(target, (w) => { if (w.length < 4) return null; const s = stem(w); if (kept.has(s)) return null; if (!seen.has(s)) seen.set(s, new Map()); seen.get(s).set(w, (seen.get(s).get(w) ?? 0) + 1); return s; }),
  }));
  const index = (side) => { const map = new Map(); rows.forEach((row, i) => row[side].forEach((w) => map.set(w, (map.get(w) ?? new Set()).add(i)))); return map; };
  const from = index('from'), to = index('to'), out = [], told = new Set();
  const common = (a, b) => { let n = 0; for (const x of a) if (b.has(x)) n++; return n; };

  for (const [term, places] of from) {
    if (places.size < 4 || skip.has(term)) continue;
    // Translations that live almost only next to this word.
    const names = [...to].map(([s, where]) => ({ s, where, hit: common(where, places) }))
      .filter(({ where, hit }) => hit >= 2 && hit / where.size >= 0.8).sort((x, y) => y.hit - x.hit);
    const [first, ...rest] = names;
    if (!first || first.hit < 3) continue;
    // "Delete episode" gives two words for "episode", but one of them belongs to "delete".
    const explained = (one, two) => [...from].some(([other, at]) => other !== term && common(one.where, at) / one.where.size >= 0.8 && common(two.where, at) / two.where.size < 0.5);
    const second = rest.find((n) => common(n.where, first.where) === 0 && !explained(n, first) && !explained(first, n));
    if (!second || (first.hit + second.hit) / places.size < 0.7 || told.has(first.s + second.s)) continue;
    told.add(first.s + second.s);
    const show = ({ s, where }) => `"${example(s)}" in ${where.size} (${[...where].slice(0, 2).map((i) => rows[i].id).join(', ')}${where.size > 2 ? ', ...' : ''})`;
    out.push({ id: null, rule: 'two-names', level: 'warning', say: `"${term}" looks translated two ways: ${show(first)} and ${show(second)}. If it is one thing, choose a word and put it in the glossary` });
  }
  return out;
}
