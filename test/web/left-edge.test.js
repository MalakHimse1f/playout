// No UI marks a selected row, a quote, a thread or an error with a line on its left edge. A left
// border is only for a divider between two panes or segments, or a drawn line.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const folder = new URL('../../src/web/css/', import.meta.url);

const DIVIDERS = new Set([
  '.right', '.drawer', '.ly-others', '.lybar-x', '.hs-values > div + div', '.fe-body[data-mode="both"] .fe-pv',
  '.wf-pane + .wf-pane', '.wf-stepctl::after', '.dc-flist::before', '.bl-saved', '.br-meter i',
  '.sco-meter .sco-limit', '.st-fold-line.v',
]);

function rules() {
  return fs.readdirSync(folder).filter((name) => name.endsWith('.css')).flatMap((name) => {
    const css = fs.readFileSync(new URL(name, folder), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
    return [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map(([, selector, body]) => ({ name, selector: selector.trim(), body }));
  });
}

test('no element is marked with an inset shadow down its left edge', () => {
  const found = rules().filter(({ body }) => /inset\s+-?(?!0[\s;])[\d.]+(?:px|em)?\s+0(?:px)?\s+0(?:px)?\s/.test(`${body};`.replace(/;/g, ' ;')));
  assert.deepEqual(found.map((r) => `${r.name} ${r.selector}`), []);
});

test('a left border is only a divider or a drawn line', () => {
  const edged = ({ body }) => [...body.matchAll(/border-(?:left|inline-start)(?:-width|-color|-style)?\s*:\s*([^;]+)/g)]
    .some(([, value]) => !/^(?:0|none)\b/.test(value.trim()));
  const found = rules().filter((r) => edged(r) && !DIVIDERS.has(r.selector));
  assert.deepEqual(found.map((r) => `${r.name} ${r.selector}`), []);
});
