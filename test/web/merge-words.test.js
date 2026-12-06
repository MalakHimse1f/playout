// PL-152: what the Merge back and Discard dialogs and the Ready to merge area say once some repositories merged.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { discardMergedWords, discardSub, mergeState, mergedWords } from '../../src/web/js/backlog/merge-words.js';

// The work tree's parts as the page reads them (spaceView).
const parts = [
  { label: 'app', target: 'main', merged: { target: 'main', sha: 'abc1234' } },
  { label: 'server', target: 'main', merged: null },
  { label: 'web', target: 'release', merged: null },
];

test('the merged parts are named, with what is not merged yet', () => {
  const state = mergeState(parts);
  assert.deepEqual(state, { merged: [{ label: 'app', target: 'main', sha: 'abc1234' }], rest: ['server', 'web'] });
  assert.equal(mergedWords(state), 'app is merged into main (abc1234) and stays merged. server and web are not merged yet.');
  assert.equal(mergedWords(mergeState(parts.slice(0, 2))), 'app is merged into main (abc1234) and stays merged. server is not merged yet.');
});

test('nothing merged says nothing extra, and Discard still says not merged', () => {
  const none = mergeState(parts.slice(1));
  assert.equal(mergedWords(none), null);
  assert.equal(discardMergedWords(none), null);
  assert.equal(discardSub('playout/f-001-20261205000000', none), 'playout/f-001-20261205000000, not merged');
});

test('Discard after a partial merge says partly merged, and that the merged commits stay on their target', () => {
  const state = mergeState(parts.slice(0, 2));
  assert.equal(discardSub('playout/f-001-20261205000000', state), 'playout/f-001-20261205000000, partly merged');
  assert.equal(discardMergedWords(state), 'app is merged into main (abc1234) and stays merged. server is not merged yet. Discarding removes the work tree and the branch, not the commits it brought to main.');
  const all = mergeState([parts[0], { label: 'web', merged: { target: 'release', sha: 'def5678' } }]);
  assert.equal(discardSub('b', all), 'b, merged');
  assert.match(discardMergedWords(all), /not the commits they brought to main and release\.$/);
});

test('an open Merge back dialog reads the work tree again when the merge stops, and the page follows', () => {
  const source = fs.readFileSync(new URL('../../src/web/js/backlog/merge.js', import.meta.url), 'utf8');
  const merge = source.slice(source.indexOf('export function confirmMerge'), source.indexOf('const commitsN'));
  // `ops` is a feature's calls or a phone build's (PL-154): ops.workTree is api.workTree for a feature.
  assert.match(merge, /catch \(error\) \{\s*const now = \(await ops\.workTree\(/);
  assert.match(source, /workTree: \(\) => api\.workTree\(s\.project\.id, s\.feature\.id\)/);
  assert.match(merge, /clear\(facts, factsOf\(now\)\);\s*onTree\?\.\(now\);\s*\}\s*throw error;/);
  assert.match(source, /h\('dt', `\$\{p\.label\} is merged into`\)/, 'a merged repository is said to be merged');
  assert.match(source, /confirmMerge\(ops, [^\n]*onTree: \(now\) => paint\(\{ \.\.\.info, workTree: now \}\) \}\)/);
  assert.match(source, /discard\.merged \? \{ merged: discard\.merged/, 'Discard reads what is merged when it opens');
});

test('at 360 px a long repository name leaves the Merge back facts room for where it merges', () => {
  // The facts' first column grows to its longest name, which squeezed "main (abc1234), stays merged" to a letter a line.
  const css = fs.readFileSync(new URL('../../src/web/css/backlog.css', import.meta.url), 'utf8');
  assert.match(css, /\.mg-dlg \.bl-facts \{ grid-template-columns: fit-content\(55%\) minmax\(0, 1fr\); \}/);
});
