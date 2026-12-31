// JSON that remembers where every value stands, so one string can be changed without touching the rest of the file.
// JSON.parse + JSON.stringify would move numeric keys to the top and rewrite the formatting.

export function read(text) {
  let i = text.charCodeAt(0) === 0xfeff ? 1 : 0;
  const fail = () => { throw new SyntaxError(`not valid JSON at line ${text.slice(0, i).split('\n').length}`); };
  const space = () => { while (/\s/.test(text[i] ?? '')) i++; };
  const string = () => {
    const from = i++;
    while (text[i] !== '"') { if (i >= text.length) fail(); i += text[i] === '\\' ? 2 : 1; }
    i++;
    try { return JSON.parse(text.slice(from, i)); } catch { return fail(); }
  };
  function value() {
    space();
    const start = i, open = text[i];
    if (open === '"') { const parsed = string(); return { value: parsed, start, end: i }; }
    if (open !== '{' && open !== '[') {
      const plain = /-?\d[\d.eE+-]*|true|false|null/y; plain.lastIndex = i;
      const found = plain.exec(text)?.[0] ?? fail();
      i += found.length;
      return { value: null, start, end: i };
    }
    const close = open === '{' ? '}' : ']', items = [];
    i++; space();
    while (text[i] !== close) {
      const keyStart = i;
      let key = String(items.length);
      if (open === '{') { if (text[i] !== '"') fail(); key = string(); space(); if (text[i++] !== ':') fail(); }
      items.push({ key, keyStart, node: value() });
      space();
      if (text[i] === ',') { i++; space(); if (text[i] === close) fail(); } else if (text[i] !== close) fail();
    }
    i++;
    return { items, list: open === '[', start, end: i };
  }
  const root = value();
  space();
  if (i < text.length) fail();
  return root;
}

export const child = (node, key) => node?.items?.findLast((item) => item.key === key)?.node;

// Every string in the file: [{path, value}], in file order.
export function strings(node, path = []) {
  if (!node.items) return typeof node.value === 'string' ? [{ path, value: node.value }] : [];
  return node.items.flatMap((item) => strings(item.node, [...path, item.key]));
}

const FORMS = ['zero', 'one', 'two', 'few', 'many', 'other'];

// Keys that should stand before a new one, the closest first. A new plural form goes next to its sisters.
function earlier(source, key) {
  const keys = source?.items?.map((item) => item.key) ?? [];
  let at = keys.indexOf(key), sisters = [];
  const [, base, form] = key.match(/^(.*_)(zero|one|two|few|many|other)$/) ?? [];
  if (form) {
    sisters = FORMS.slice(0, FORMS.indexOf(form)).reverse().map((name) => base + name);
    if (at < 0) at = keys.findIndex((name) => FORMS.some((f) => name === base + f));
  }
  return [...sisters, ...(at < 0 ? [...keys] : keys.slice(0, at)).reverse()];
}

// Returns the text of the file with one string written in. `source` is the tree of the source file: it gives the order.
export function put(text, path, value, source) {
  let node = read(text), depth = 0, twin = source;
  for (; depth < path.length; depth++) {
    const next = child(node, path[depth]);
    if (!next) break;
    node = next; twin = child(twin, path[depth]);
  }
  if (depth === path.length) return text.slice(0, node.start) + JSON.stringify(value) + text.slice(node.end);
  if (!node.items) throw new Error(`"${path.slice(0, depth).join('.')}" is a text in the translation and a group in the source`);

  const eol = text.includes('\r\n') ? '\r\n' : '\n';
  const unit = text.match(/\n([ \t]+)["{[]/)?.[1] ?? '  ';
  const indentAt = (at) => text.slice(text.lastIndexOf('\n', at - 1) + 1).match(/^[ \t]*/)[0];
  const oneLine = node.items.length > 0 && !text.slice(node.start, node.items[0].keyStart).includes('\n');
  const inner = node.items.length ? indentAt(node.items[0].keyStart) : indentAt(node.start) + unit;

  // The missing part of the path may need new groups around the string.
  const kinds = [];
  for (let n = twin, d = depth; d < path.length; d++) { kinds.push(!!n?.list); n = child(n, path[d]); }
  const wrap = (d, indent) => {
    const label = kinds[d - depth] ? '' : `${JSON.stringify(path[d])}: `;
    if (d === path.length - 1) return label + JSON.stringify(value);
    const [open, close] = kinds[d + 1 - depth] ? '[]' : '{}';
    return `${label}${open}${eol}${indent}${unit}${wrap(d + 1, indent + unit)}${eol}${indent}${close}`;
  };
  const piece = wrap(depth, inner);
  if (!node.items.length) return `${text.slice(0, node.start + 1)}${eol}${inner}${piece}${eol}${indentAt(node.start)}${text.slice(node.end - 1)}`;
  const before = earlier(twin, path[depth]).map((key) => node.items.findLast((item) => item.key === key)).find(Boolean);
  const gap = oneLine ? ' ' : eol + inner;
  if (before) return `${text.slice(0, before.node.end)},${gap}${piece}${text.slice(before.node.end)}`;
  // Nothing from the source stands before it: first place, but after "@@locale" and other file headers.
  const header = node.items.findLast((item) => item.key.startsWith('@@'));
  if (header) return `${text.slice(0, header.node.end)},${gap}${piece}${text.slice(header.node.end)}`;
  return `${text.slice(0, node.items[0].keyStart)}${piece},${gap}${text.slice(node.items[0].keyStart)}`;
}
