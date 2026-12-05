// PL-011: the Layout check finds a control under a camera from the device kit's reserved regions, with Guides off,
// and the habit tracker's New habit sheet keeps Save clear of the iPhone Duo's inner camera.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

import { DV } from '../../kits/devices/devices.js';
import { EXAMPLES } from '../../kits/components/examples.js';
import { measureLayouts } from '../../src/server/layout-measure.js';
import { issueWords } from '../../src/server/layout-requests.js';
import { findBrowser } from '../../src/server/raster.js';

const served = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (spec, context, next) => { const map = ${JSON.stringify(served)}; const at = Object.keys(map).find((k) => spec.startsWith(k)); return next(at ? map[at] + spec.slice(at.length) : spec, context); };`)}`);
const { howText, issueText } = await import('../../src/web/js/layout/check-words.js');
let noBrowser = false;
try { findBrowser(); } catch (error) { noBrowser = error.message; }

const layout = { screens: EXAMPLES.screens, parts: [{ id: 'habit-row', name: 'Habit row' }, { id: 'save-habit', name: 'Save' }] };
const record = { stage: { layout }, choices: {}, facts: {}, slice: {}, thin: {}, extra: { decisions: [], options: {} } };
const measure = async (states) => (await measureLayouts(record, { targets: [{ id: 'duo', states }] }, [layout]))[0];

test('a control under a camera in a shipped pose is an issue that names the screen, pose and control, Guides off', { skip: noBrowser, timeout: 60000 }, async () => {
  // Open, portrait draws no guides: the inner camera sits over the Today list's rows on the left edge.
  assert.ok(!DV.state('duo', 'open-portrait').guides);
  const report = await measure(['open-portrait']);
  const issue = report.issues.find((item) => item.kind === 'reserved' && item.part === 'habit-row');
  assert.ok(issue, JSON.stringify(report.issues));
  assert.equal(issue.screen, 'today');
  assert.deepEqual(issue.affected, ['duo/open-portrait']);
  assert.equal(issue.cutout, 'inner camera');
  assert.deepEqual(issueText(layout, issue), {
    title: 'Habit row is under the inner camera',
    body: 'The device keeps this spot for its inner camera, so Habit row cannot be tapped there. On Today list and Habit history, iPhone Duo Open, portrait.',
  });
  assert.equal(issueWords(issue, record), 'Habit row sits under the inner camera on Today list, Habit history (duo/open-portrait). Move it clear of that spot.');
  assert.match(howText(report.devices), /no control sits under a camera/);
});

test('the New habit sheet keeps Save clear of the inner camera in Vertical controls and Open, landscape', { skip: noBrowser, timeout: 60000 }, async () => {
  const report = await measure(['vertical-controls', 'open-landscape']);
  assert.equal(report.states, 2);
  assert.deepEqual(report.issues.filter((item) => item.kind === 'reserved'), []);
});
