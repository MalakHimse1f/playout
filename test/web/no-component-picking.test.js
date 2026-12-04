// The owner's rule: a person never picks or adds a component. The library is a tool agents draw from; a drawing
// changes only by comment, through an agent. Nothing in the app offers or describes picking.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

const web = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/web');
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : [path.join(dir, e.name)]));
const sources = files(path.join(web, 'js')).filter((f) => f.endsWith('.js')).map((f) => ({ f: path.relative(web, f).split(path.sep).join('/'), text: fs.readFileSync(f, 'utf8') }));
const read = (rel) => fs.readFileSync(path.join(web, rel), 'utf8');

test('no control in the app picks, adds or removes a component, or saves a component preference', () => {
  const offers = [/Add to screen/, /Remove from screen/, /Components and preferences/, /Save my changes for/, /Choose what builds each part/, /Add them to a screen/,
    /kind: 'library', screen/, /kind: 'component', part/, /layoutTrials/, /componentsPanel/];
  for (const { f, text } of sources) for (const offer of offers) assert.doesNotMatch(text, offer, `${f} offers picking: ${offer}`);
});

test('the only layout action a person sends is a request to measure the drawings again', () => {
  const sends = sources.flatMap(({ f, text }) => [...text.matchAll(/'layoutStudio', \[([^\]]*)\]/g)].map((m) => `${f}: ${m[1]}`));
  assert.deepEqual(sends, ["js/state.js: { kind: 'check' }"]);
});

test('the library page says agents draw from it, and the library opens to read', () => {
  const library = read('js/views/library.js');
  assert.match(library, /Agents draw from this library when they lay out a screen or answer a comment/);
  assert.doesNotMatch(library, /\bchange\b\s*[,(}]/, 'the browser takes no way to change a screen');
  assert.match(read('js/steps/layout.js'), /The agent picks the components from the component library/);
});

test('the component library describes itself as what agents draw from, not what people add', () => {
  const head = fs.readFileSync(path.join(web, '../../kits/library/components.js'), 'utf8').split('\n').slice(0, 3).join('\n');
  assert.match(head, /agents draw from/);
  assert.doesNotMatch(head, /people can add/);
});
