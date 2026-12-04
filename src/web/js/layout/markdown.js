// The Markdown the spec renderer writes (and a team's own template may write), read into blocks and
// shown with h(). Headings, fenced blocks, tables, nested lists, check boxes, paragraphs, **bold** and
// `code`, HTTP(S) links, and backslash escapes (a person's words are escaped: \*\* shows as **). Nothing is
// parsed as HTML.
// ui.js has prose() for plain habits; it has no tables, fences or inline marks.

import { webReference } from '/core/discovery.js';
import { h } from '../ui.js';

const FENCE = /^\s*(~~~+|```+)\s*([\w-]*)\s*$/;
const HEAD = /^(#{1,6})\s+(.*)$/;
const ITEM = /^(\s*)(?:([-*+])|(\d+)[.)])\s+(.*)$/;
const ROW = /^\s*\|(.*)\|\s*$/;

const cells = (line) => ROW.exec(line)[1].split(/(?<!\\)\|/).map((c) => c.replace(/\\\|/g, '|').trim());

/** Text → [{ t: 'h', level, text } | { t: 'fence', lang, lines } | { t: 'table', head, rows } | { t: 'list', ordered, items } | { t: 'p', text }] */
export function parse(text) {
  const lines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  let i = 0;
  while (i < lines.length) {
    const line = lines[i];
    if (!line.trim()) { i += 1; continue; }
    const fence = FENCE.exec(line);
    if (fence) {
      const body = [];
      for (i += 1; i < lines.length && !lines[i].trim().startsWith(fence[1]); i += 1) body.push(lines[i]);
      i += 1;
      out.push({ t: 'fence', lang: fence[2], lines: body });
      continue;
    }
    const head = HEAD.exec(line);
    if (head) { out.push({ t: 'h', level: head[1].length, text: head[2].trim() }); i += 1; continue; }
    if (ROW.test(line) && /^\s*\|[\s:|-]+\|\s*$/.test(lines[i + 1] ?? '')) {
      const table = { t: 'table', head: cells(line), rows: [] };
      for (i += 2; i < lines.length && ROW.test(lines[i]); i += 1) table.rows.push(cells(lines[i]));
      out.push(table);
      continue;
    }
    if (ITEM.test(line)) {
      const root = { t: 'list', ordered: Boolean(ITEM.exec(line)[3]), items: [] };
      const stack = [{ indent: ITEM.exec(line)[1].length, list: root }];
      for (; i < lines.length; i += 1) {
        const m = ITEM.exec(lines[i]);
        if (!m) {
          // a line that carries on the item above it
          if (lines[i].trim() && /^\s{2,}/.test(lines[i]) && !FENCE.test(lines[i])) { stack.at(-1).list.items.at(-1).text += ` ${lines[i].trim()}`; continue; }
          break;
        }
        const indent = m[1].length;
        while (stack.length > 1 && indent < stack.at(-1).indent) stack.pop();
        if (indent > stack.at(-1).indent) {
          const parent = stack.at(-1).list.items.at(-1);
          parent.sub = { t: 'list', ordered: Boolean(m[3]), items: [] };
          stack.push({ indent, list: parent.sub });
        }
        const box = /^\[([ xX])\]\s+(.*)$/.exec(m[4]);
        stack.at(-1).list.items.push({ text: box ? box[2] : m[4], check: box ? box[1] !== ' ' : null, sub: null });
      }
      out.push(root);
      continue;
    }
    const para = [line.trim()];
    for (i += 1; i < lines.length && lines[i].trim() && !FENCE.test(lines[i]) && !HEAD.test(lines[i]) && !ITEM.test(lines[i]) && !ROW.test(lines[i]); i += 1) para.push(lines[i].trim());
    out.push({ t: 'p', text: para.join(' ') });
  }
  return out;
}

/** A spec split at its headings: { lead: blocks before "# ", title, intro, sections: [{ title, blocks, subs: [{ title, blocks }] }] }. */
export function outline(text) {
  const doc = { lead: [], title: null, intro: [], sections: [] };
  let into = doc.lead, section = null;
  for (const b of parse(text)) {
    if (b.t === 'h' && b.level === 1 && doc.title === null) { doc.title = b.text; into = doc.intro; continue; }
    if (b.t === 'h' && b.level <= 2) {
      section = { title: b.text, blocks: [], subs: [] };
      doc.sections.push(section);
      into = section.blocks;
      continue;
    }
    if (b.t === 'h' && b.level === 3 && section) {
      const sub = { title: b.text, blocks: [] };
      section.subs.push(sub);
      into = sub.blocks;
      continue;
    }
    into.push(b);
  }
  return doc;
}

const INLINE = /\\[!-/:-@[-`{-~]|\*\*[^*]+\*\*|`[^`]+`|\[([^\[\]\n]+)\]\((?:<([^\s<>]+)>|([^\s()<>]+))\)/g;

/** Inline marks and plain HTTP(S) links as DOM nodes. */
export function inline(text) {
  const source = String(text ?? '');
  const nodes = [];
  let end = 0;
  for (const match of source.matchAll(INLINE)) {
    const [piece, label, angled, bare] = match;
    if (match.index > end) nodes.push(source.slice(end, match.index));
    if (piece.startsWith('\\')) nodes.push(piece[1]);
    else if (piece.startsWith('**')) nodes.push(h('b', piece.slice(2, -2)));
    else if (piece.startsWith('`')) nodes.push(h('code', piece.slice(1, -1)));
    else {
      const href = webReference(angled ?? bare);
      nodes.push(href ? h('a.md-link', { href, attrs: { target: '_blank', rel: 'noopener noreferrer' } }, label) : piece);
    }
    end = match.index + piece.length;
  }
  if (end < source.length) nodes.push(source.slice(end));
  return nodes;
}

const KEYWORD = /^(\s*)(Given|When|Then|And|But|Scenario|Feature)\b\s*:?\s*(.*)$/;

/** A fenced block. Gherkin lines get their keyword in a column of its own. */
export function fenceBlock({ lang, lines }) {
  const gherkin = /gherkin|feature/i.test(lang) || (!lang && lines.some((l) => /^\s*Given\b/.test(l)));
  if (!gherkin) return h('pre.md-pre', h('code', lines.join('\n')));
  return h('div.md-gherkin', lines.filter((l) => l.trim()).map((l) => {
    const m = KEYWORD.exec(l);
    return m
      ? h(`p.md-gk.${m[2].toLowerCase()}`, h('span.k', m[2]), ' ', h('span.v', inline(m[3])))
      : h('p.md-gk', h('span.k'), h('span.v', inline(l.trim())));
  }));
}

export function listBlock(list) {
  return h(list.ordered ? 'ol.md-list' : 'ul.md-list', list.items.map((item) => h('li', { class: { checked: item.check === true, unchecked: item.check === false } },
    item.check === null ? null : h('i.md-check', { attrs: { role: 'img', 'aria-label': item.check ? 'Done' : 'Not done' } }),
    h('span', inline(item.text)),
    item.sub ? listBlock(item.sub) : null)));
}

export const tableBlock = (table, cell = (text) => inline(text)) => h('div.md-tablewrap', h('table.md-table',
  h('thead', h('tr', table.head.map((c) => h('th', inline(c))))),
  h('tbody', table.rows.map((r) => h('tr', table.head.map((name, i) => h('td', { data: { label: name } }, cell(r[i] ?? '', i, name))))))));

/** Any block, the plain way. */
export function block(b) {
  if (b.t === 'p') return h('p.md-p', inline(b.text));
  if (b.t === 'h') return h(`h${Math.min(Math.max(b.level, 3), 4)}`, inline(b.text));
  if (b.t === 'fence') return fenceBlock(b);
  if (b.t === 'table') return tableBlock(b);
  return listBlock(b);
}
