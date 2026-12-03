// No browser disclosure and no browser drop-down in the app: disclosure() and picker() from
// src/web/js/controls.js stand in for them. kit-demo.html is a developer page and is not part of the app.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const folder = fileURLToPath(new URL('../../src/web/', import.meta.url));
const DEVELOPER_PAGES = new Set(['kit-demo.html']);
const NAMES = 'details|summary|select|option|optgroup|datalist';

const FORMS = [
  new RegExp(`\\bh\\(\\s*(['"\`])(?:${NAMES})(?=[.#\\['"\`\\s]|\\$\\{)`, 'gi'), // h('select.in', …)
  new RegExp(`\\bcreateElement(?:NS)?\\([^)]*(['"\`])(?:${NAMES})\\1`, 'gi'), // document.createElement('details')
  new RegExp(`<(?:${NAMES})(?=[\\s/>])`, 'gi'), // markup in a page or a string
];

/** Comments may name the elements; only code and markup are read. */
const code = (text) => text
  .replace(/^[ \t]*\/\*[\s\S]*?\*\//gm, (m) => m.replace(/[^\n]/g, ''))
  .replace(/<!--[\s\S]*?-->/g, (m) => m.replace(/[^\n]/g, ''))
  .replace(/^[ \t]*\/\/.*$/gm, '');

const found = (text) => {
  const cleaned = code(text);
  const lines = cleaned.split('\n');
  const hits = new Map();
  for (const form of FORMS) {
    form.lastIndex = 0;
    for (const match of cleaned.matchAll(form)) {
      const n = cleaned.slice(0, match.index).split('\n').length;
      if (!hits.has(n)) hits.set(n, `${n}: ${lines[n - 1].trim().slice(0, 100)}`);
    }
  }
  return [...hits.entries()].sort(([a], [b]) => a - b).map(([, line]) => line);
};

test('the app makes no native details, summary or select', () => {
  const files = fs.readdirSync(folder, { recursive: true })
    .map((name) => name.replaceAll('\\', '/'))
    .filter((name) => /\.(?:js|html)$/.test(name) && !DEVELOPER_PAGES.has(name));
  assert.ok(files.includes('js/controls.js') && files.includes('index.html'), 'the web folder was read');
  assert.deepEqual(files.flatMap((name) => found(fs.readFileSync(`${folder}/${name}`, 'utf8')).map((at) => `${name}:${at}`)), []);
});

test('the check sees each way of making one', () => {
  for (const line of [
    "h('details.more', h('summary', 'More'))",
    'h(`select.in.sel`, {}, options)',
    "h('select', props)",
    "h('select[name=part]', props)",
    "h(\n  'details',\n  body\n)",
    'h(`details${cls}`)',
    "document.createElement('select')",
    "document.createElement(\n  'DETAILS'\n)",
    "box.innerHTML = '<details><summary>More</summary></details>';",
    '<select name="part">',
    "h('datalist', { id: 'x' })",
  ]) assert.equal(found(line).length, 1, line);
  for (const line of [
    '// in place of <details> and <select>',
    "const details = (id) => disclosure({ key: id });",
    "paintRight('summary', summaryPane(model))",
    "select(() => currentKey(), watch)",
    "select('kt-kit', 'Component kit', options)",
    "h('div.summary', words)",
  ]) assert.deepEqual(found(line), [], line);
});
