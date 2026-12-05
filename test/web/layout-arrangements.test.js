// PL-026: a selected frame offers other arrangements of its screen, and Compare versions shows the current drawing
// beside each alternative, labeled, all on the same screen and in the same device and pose.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/web/js/layout/inspect.js', import.meta.url), 'utf8');
const compare = source.slice(source.indexOf('function compare('), source.indexOf('function arrangements('));
const section = source.slice(source.indexOf('function arrangements('), source.indexOf('function paint('));

test('a selected frame asks for alternatives of its screen in the pose on show', () => {
  assert.match(section, /'Ask for alternatives'/);
  assert.match(section, /request\('POST', url, \{ screen: e\.id, target: sel\.target, state: sel\.state \}\)/);
  assert.match(section, /'Compare versions'/);
  assert.match(source, /arrangements\(e\),\n\s+poseSection\(\)/, 'the section is in the selected frame\'s pane');
});

test('every version is labeled and drawn on the same screen, device and pose', () => {
  assert.match(compare, /figure\('Current drawing', data\.layout, e,/);
  assert.match(compare, /`Alternative \$\{String\.fromCharCode\(65 \+ i\)\}`/);
  assert.match(source, /mergeLayout\(data\.layout, \{ screens: \[v\.screen\], parts: v\.parts \}\)/);
  assert.match(compare, /alternative\(v\), v\.screen,/);
  assert.match(compare, /flatThumb\(layout, entry, sel\.target, sel\.state,/, 'one pose for all');
  assert.match(compare, /sub: poseWords\(e\)/, 'the screen and pose are named once');
});

test('the comparison follows the arrangements and the run in the right pane', () => {
  const layout = fs.readFileSync(new URL('../../src/web/js/steps/layout.js', import.meta.url), 'utf8');
  assert.match(layout, /data\.view\.record\.arrangements \?\? null/);
});

test('alternatives drawn for an earlier drawing say so, and are shown without the person\'s own arrangement edits', () => {
  assert.match(source, /const EARLIER = 'Drawn for an earlier drawing'/);
  assert.match(section, /arrangementStale\(data\.view\.record, found\)/);
  assert.match(section, /compare\(e, found, stale\)/);
  assert.match(compare, /stale \? h\('p', h\('span\.tag', EARLIER\)/);
  assert.match(source, /studio: \{ \.\.\.merged\.studio, edits: \[\] \}/);
  assert.match(compare, /alternative\(v\), v\.screen/);
});
