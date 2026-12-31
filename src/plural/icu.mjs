// Copied from plural21 (https://github.com/Joestarsan/plural21), src/icu.mjs, version 0.1.0. Fix bugs there first, then copy again.
// A small ICU MessageFormat parser. Returns a list of parts:
//   'text' | {hash:true} | {arg, type?, style?} | {arg, type:'plural'|'selectordinal'|'select', offset, branches:[{key, parts}]}

export class IcuError extends Error {}

const CHOICE = new Set(['plural', 'selectordinal', 'select']);

// quotes: 'icu'     an apostrophe quotes only right before { } or #  (FormatJS, next-intl)
//         'flutter' '...' quotes everything inside                    (l10n.yaml use-escaping: true)
//         false     apostrophes are plain text                        (Flutter default)
// hash:   true when # stands for the number, false when it is plain text (Flutter)
export function parse(text, { quotes = 'icu', hash = true } = {}) {
  let i = 0;
  const fail = (what) => { throw new IcuError(`${what} at character ${i + 1}`); };
  const take = (re) => { re.lastIndex = i; const m = re.exec(text); if (m) i += m[0].length; return m?.[0]; };
  const space = () => take(/\s*/y);
  const expect = (ch) => { if (text[i] !== ch) fail(`expected "${ch}"`); i++; };

  function message(nested, inPlural) {
    const parts = [];
    let plain = '';
    const flush = () => { if (plain) parts.push(plain); plain = ''; };
    while (i < text.length) {
      const ch = text[i];
      if (ch === "'" && quotes) {
        if (text[i + 1] === "'") { plain += "'"; i += 2; continue; }
        const opens = quotes === 'flutter' ? text.indexOf("'", i + 1) > 0 : /[{}]/.test(text[i + 1] ?? '') || (inPlural && text[i + 1] === '#');
        if (opens) {
          i++;
          while (i < text.length && !(text[i] === "'" && text[i + 1] !== "'")) { if (text[i] === "'") i++; plain += text[i++]; }
          i++;
          continue;
        }
      }
      if (ch === '}') { if (nested) break; fail('unexpected "}"'); }
      if (ch === '{') { flush(); parts.push(argument(inPlural)); continue; }
      if (ch === '#' && hash && inPlural) { flush(); parts.push({ hash: true }); i++; continue; }
      plain += ch; i++;
    }
    flush();
    return parts;
  }

  function argument(inPlural) {
    expect('{'); space();
    const arg = take(/[^\s{},]+/y) ?? fail('expected a name');
    space();
    if (text[i] === '}') { i++; return { arg }; }
    expect(','); space();
    const type = take(/[a-zA-Z]+/y) ?? fail('expected a type');
    space();
    if (text[i] === '}' && !CHOICE.has(type)) { i++; return { arg, type }; }
    expect(',');
    if (!CHOICE.has(type)) {
      const from = i;
      for (let depth = 1; depth; i++) {
        if (i >= text.length) fail('a "{" is never closed');
        if (text[i] === '{') depth++; else if (text[i] === '}') depth--;
      }
      return { arg, type, style: text.slice(from, i - 1).trim() };
    }
    space();
    const offset = +(take(/offset\s*:\s*\d+/y)?.match(/\d+/)[0] ?? 0);
    const branches = [];
    for (;;) {
      space();
      if (text[i] === '}') { i++; break; }
      const key = take(/=?\s*[^\s{},]+/y)?.replace(/\s/g, '') ?? fail(i >= text.length ? 'a "{" is never closed' : 'expected a branch name');
      space(); expect('{');
      const parts = message(true, type === 'select' ? inPlural : true);
      if (i >= text.length) fail('a "{" is never closed');
      expect('}');
      branches.push({ key, parts });
    }
    if (!branches.length) fail(`"${type}" has no branches`);
    return { arg, type, offset, branches };
  }

  return message(false, false);
}

export function* pluralsIn(parts) {
  for (const part of parts) {
    if (!part.branches) continue;
    if (part.type !== 'select') yield part;
    for (const branch of part.branches) yield* pluralsIn(branch.parts);
  }
}

// Is the number `arg` printed whichever way the inner choices go?
export function prints(parts, arg, hashIsOurs = true) {
  return parts.some((part) => {
    if (typeof part === 'string') return false;
    if (part.hash) return hashIsOurs;
    if (!part.branches) return part.arg === arg;
    const ours = part.type === 'select' ? hashIsOurs : part.arg === arg;
    return part.branches.every((b) => prints(b.parts, arg, ours));
  });
}

// Does the sentence show the number of this plural somewhere outside of it? Then its branches may stay silent.
export function elsewhere(parts, plural) {
  return parts.some((part) => {
    if (part === plural || typeof part === 'string' || part.hash) return false;
    if (!part.branches) return part.arg === plural.arg;
    if (part.arg === plural.arg && part.type !== 'select') return prints(part.branches.find((b) => b.key === 'other')?.parts ?? [], part.arg);
    return part.branches.some((b) => elsewhere(b.parts, plural));
  });
}

// What the reader sees for one number. Inside a select it follows the path that loses the number, if there is one.
export function render(parts, arg, n, hashIsOurs = true) {
  return parts.map((part) => {
    if (typeof part === 'string') return part;
    if (part.hash) return hashIsOurs ? n : '#';
    if (!part.branches) return part.arg === arg ? n : `{${part.arg}}`;
    const ours = part.type === 'select' ? hashIsOurs : part.arg === arg;
    const branch = part.branches.find((b) => !prints(b.parts, arg, ours)) ?? part.branches.at(-1);
    return render(branch.parts, arg, n, ours);
  }).join('');
}
