// A focused field with something typed in it does not hold an outside edit back (docs/REPOSITORY-FORMAT.md section 6,
// PL-060): the feature refreshes underneath within two seconds, and the field keeps its focus, caret and draft.
import assert from 'node:assert/strict';
import { test } from 'node:test';

/** Just enough of a DOM element for live.js: a path under #app, focus, a value and a caret. */
function el(tag, { cls, k, attrs = {}, field = false } = {}) {
  const node = {
    tagName: tag.toUpperCase(),
    classList: cls ? [cls] : [],
    dataset: k ? { k } : {},
    parentElement: null,
    children: [],
    tabIndex: field ? 0 : -1,
    value: '',
    selectionStart: 0,
    selectionEnd: 0,
    inputs: 0,
    get isConnected() { let n = this; while (n.parentElement) n = n.parentElement; return n === app; },
    matches: (sel) => field && sel !== '[contenteditable]' && sel.includes('textarea'),
    contains(other) { for (let n = other; n; n = n.parentElement) if (n === this) return true; return false; },
    getAttribute: (name) => (name === 'data-k' ? k : attrs[name]) ?? null,
    setSelectionRange(a, b) { this.selectionStart = a; this.selectionEnd = b; },
    focus() { document.activeElement = this; },
    dispatchEvent(e) { if (e.type === 'input') this.inputs++; },
    append(...kids) { for (const kid of kids) { kid.parentElement = this; this.children.push(kid); } },
    replaceChildren(...kids) { for (const kid of this.children) kid.parentElement = null; this.children = []; this.append(...kids); },
  };
  return node;
}

const app = el('div');
globalThis.document = { activeElement: null, body: {}, getElementById: (id) => (id === 'app' ? app : null), querySelector: () => null, addEventListener() {} };
globalThis.getSelection = () => null;
globalThis.requestAnimationFrame = (fn) => fn();
globalThis.scrollX = 0;
globalThis.scrollY = 0;
globalThis.scrollTo = () => {};
const { busy, keepPlace, whenCalm } = await import('../../src/web/js/live.js');

const reply = () => el('textarea', { cls: 'ta', k: 'reply/p/f/c1', attrs: { 'aria-label': 'Reply' }, field: true });

test('an outside edit lands within two seconds while a field with typed text has focus, and the draft stays', (t) => {
  t.mock.timers.enable({ apis: ['setInterval', 'setTimeout', 'Date'], now: 10_000 });
  const pane = el('div', { cls: 'pane' });
  const field = reply();
  pane.append(el('h2', { cls: 'title' }), field);
  app.replaceChildren(pane);
  field.value = 'half typed';
  field.setSelectionRange(4, 4);
  field.focus();
  assert.equal(busy(), null, 'typed text in a focused field does not hold the change');

  const heard = Date.now();
  let landed = null;
  // The repaint of the feature: the title is new, and the reply field is drawn again, empty.
  whenCalm('feature-reply:p/f', () => keepPlace(() => {
    pane.replaceChildren(el('h2', { cls: 'title' }), reply());
    landed = Date.now();
  }), heard);
  for (let ms = 0; ms < 3000 && landed === null; ms += 50) t.mock.timers.tick(50);
  assert.ok(landed !== null && landed - heard <= 2000, 'the feature refreshed within two seconds');

  const now = pane.children[1];
  assert.notEqual(now, field, 'the field was drawn again');
  assert.equal(document.activeElement, now, 'it keeps focus');
  assert.equal(now.value, 'half typed', 'it keeps the draft');
  assert.deepEqual([now.selectionStart, now.selectionEnd], [4, 4], 'it keeps the caret');
  assert.equal(now.inputs, 1, 'the view hears the draft, as if typed');
});

test('a field drawn again from the record in place keeps the draft, and another field never gets it', () => {
  const pane = el('div', { cls: 'pane' });
  const field = reply();
  pane.append(field);
  app.replaceChildren(pane);
  field.value = 'my words';
  field.focus();
  keepPlace(() => { field.value = 'from the file'; });
  assert.equal(field.value, 'my words');

  field.value = 'kept for its own thread';
  keepPlace(() => pane.replaceChildren(el('textarea', { cls: 'ta', k: 'reply/p/f/c2', attrs: { 'aria-label': 'Reply' }, field: true })));
  assert.equal(pane.children[0].value, '', 'a different thread\'s field is left as it is');
});
