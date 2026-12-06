import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { ON_INK, ON_INK_MARKS, renderPrototype } from '../../src/server/prototype.js';
import { sampleHTML, tokenValue } from '../../src/web/js/visual/sample.js';

const load = (name) => JSON.parse(readFileSync(new URL(`../core/fixtures/${name}.json`, import.meta.url)));
const at = '2026-12-05T09:00:00Z';
const project = { dir: '/nonexistent', settings: { ...load('habit-project'), kit: null, targets: [{ id: 'iphone', states: ['portrait'] }] } };
const concept = () => {
  const record = load('habit-record');
  record.brief = { text: 'Start a habit', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait' } };
  record.stage.layout.appearance = { accent: '#355e55', surface: '#e8f3ef' };
  return record;
};
const look = (html) => html.match(/<style>[\s\S]*\n(:root\{--prototype-accent[\s\S]*?)<\/style>/)[1];

test('without an accepted direction the prototype keeps the layout agent\'s colors, byte for byte', () => {
  const plain = renderPrototype(concept(), project);
  assert.equal(look(plain), ':root{--prototype-accent:#355e55;--prototype-text:#ffffff;--prototype-surface:#e8f3ef}');
  const proposed = R.setVisual(concept(), load('visual-directions'), { by: 'agent', seat: 'agent', at }).record;
  assert.equal(renderPrototype(proposed, project), plain, 'directions proposed but none accepted change nothing');
});

test('an accepted direction gives the prototype its colors and type', () => {
  let record = R.setVisual(concept(), load('visual-directions'), { by: 'agent', seat: 'agent', at }).record;
  record = R.reviewVisual(record, 'night', 'accepted', { by: 'Lane', seat: 'product', at }).record;
  const css = look(renderPrototype(record, project));
  assert.doesNotMatch(css, /#355e55|#e8f3ef/, 'the layout agent\'s appearance is not used');
  assert.match(css, /--prototype-accent:#ff5a36;--prototype-text:#000000;--prototype-surface:#1d1f23/);
  assert.match(css, /\.wf,\.lbc\{--ink:#f4f4f2;.*--f1:#111214;--f2:#1d1f23;/);
  assert.match(css, /\.wf\{font-size:calc\(17 \* var\(--wp\)\);line-height:1\.294;font-weight:400\}/);
  assert.match(css, /\.wf \.wf-largetitle\{font-size:calc\(28 \* var\(--wp\)\);line-height:calc\(34 \* var\(--wp\)\);font-weight:700\}/);
  assert.match(css, /\[data-dv-target="iphone"\] :is\(\.wf,\.lbc\)\{--wf-sans:'SF Pro Text',system-ui,sans-serif\}/);
  assert.match(css, /\[data-dv-target="iphone"\] \.wf \.wf-largetitle,\[data-dv-target="iphone"\] \.wf \.wf-navtitle\{font-family:'Helvetica Neue',system-ui,sans-serif\}/);
});

test('a dark direction leaves no white text or mark on an ink fill', () => {
  const sheet = (file) => readFileSync(new URL(`../../src/web/${file}`, import.meta.url), 'utf8');
  const rules = [...sheet('css/wire.css').matchAll(/([^{}]+)\{([^{}]*)\}/g)]
    .flatMap(([, selectors, body]) => selectors.split(',').map((x) => ({ selector: x.trim().replace(/\s*>\s*/g, '>'), body })));
  const white = (body) => /#fff\b|#ffffff|white\b/i.test(body.replace(/white-space/g, ''));
  const inked = rules.filter(({ body }) => /background:\s*var\(--wf-ink\)/.test(body)).map(({ selector }) => selector);
  // Parts the prototype already fills with the accent and --prototype-text.
  const accented = [...sheet('prototype.css').matchAll(/\.wf (\.[\w.-]+)/g)].map(([, x]) => x);
  // White on an ink fill: the filled rule itself, or a rule drawn inside it (its pseudo-elements and children).
  const onInk = rules.filter(({ selector, body }) => white(body) && inked.some((f) => selector === f || (selector.startsWith(f) && !/[\w-]/.test(selector[f.length]))));
  const handled = [...ON_INK, ...ON_INK_MARKS, ...accented];
  for (const { selector } of onInk) assert.ok(handled.includes(selector), `${selector} draws white on ink; repaint it in prototypeLook`);
  assert.ok(onInk.length >= 6, 'the scan finds the known parts');

  let record = R.setVisual(concept(), load('visual-directions'), { by: 'agent', seat: 'agent', at }).record;
  record = R.reviewVisual(record, 'night', 'accepted', { by: 'Lane', seat: 'product', at }).record;
  const css = look(renderPrototype(record, project));
  assert.ok(css.includes(`${ON_INK.map((x) => `.wf ${x}`).join(',')}{color:#111214}`));
  assert.ok(css.includes(`${ON_INK_MARKS.map((x) => `.wf ${x}`).join(',')}{background:#111214}`));
  assert.doesNotMatch(css, /#fff\b/);
});

test('PL-147: mid-tone accent: the Visual sample and the prototype show the same readable text on the accent and on the status bar', () => {
  let record = R.setVisual(concept(), load('visual-directions'), { by: 'agent', seat: 'agent', at }).record;
  record = R.reviewVisual(record, 'night', 'accepted', { by: 'Lane', seat: 'product', at }).record;
  const night = R.approvedVisual(record);
  assert.equal(tokenValue(night.tokens.color, 'accent'), '#ff5a36');
  const sample = sampleHTML(night, 'iphone', 'portrait');
  const css = look(renderPrototype(record, project));
  const onAccentSample = sample.match(/background:#ff5a36;color:(#[\da-f]{6})/)[1];
  const onAccentPrototype = css.match(/--prototype-text:(#[\da-f]{6})/)[1];
  assert.equal(onAccentSample, onAccentPrototype, 'the same text color on the accent');
  assert.equal(onAccentSample, '#000000', 'black measures 6.8:1 on #ff5a36, white 3.1:1');
  // The status bar on the dark background: light in both.
  assert.match(sample, /--dv-status:#ffffff/);
  assert.match(css, /\.dv\{--dv-status:#ffffff\}/);
  const kit = readFileSync(new URL('../../kits/devices/devices.css', import.meta.url), 'utf8');
  for (const part of ['.dv-at>b{', '.dv-batt{', '.dv-hi{']) {
    const rule = kit.slice(kit.indexOf(part), kit.indexOf('}', kit.indexOf(part)));
    assert.match(rule, /var\(--dv-status,#000\)/, `${part} draws in the status color`);
  }
  // A light direction keeps a dark status bar.
  record = R.reviewVisual(record, 'paper', 'accepted', { by: 'Lane', seat: 'product', at }).record;
  assert.match(look(renderPrototype(record, project)), /\.dv\{--dv-status:#000000\}/);
  assert.match(sampleHTML(R.approvedVisual(record), 'iphone', 'portrait'), /--dv-status:#000000/);
});

test('PL-147: a font family given as a CSS list stays a usable list in the prototype', () => {
  const visual = load('visual-directions');
  visual.options[1].tokens.type.find((t) => t.role === 'body').font[0].family = '"Inter", sans-serif';
  let record = R.setVisual(concept(), visual, { by: 'agent', seat: 'agent', at }).record;
  record = R.reviewVisual(record, 'night', 'accepted', { by: 'Lane', seat: 'product', at }).record;
  const css = look(renderPrototype(record, project));
  assert.match(css, /\[data-dv-target="iphone"\] :is\(\.wf,\.lbc\)\{--wf-sans:'Inter',sans-serif\}/);
  assert.doesNotMatch(css, /'Inter sans-serif'/);
});
