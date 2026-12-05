// PL-011: the Layout check finds a control under a camera from the device kit's reserved regions, with Guides off,
// and the habit tracker's New habit sheet keeps Save clear of the iPhone Duo's inner camera in Vertical controls.
// The inner camera is there only while it is active: it counts only in Vertical controls, the pose that draws its
// reserved regions. In the other poses the system moves the interface aside, so their drawings stay as they were.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

import { DV } from '../../kits/devices/devices.js';
import { EXAMPLES, GALLERY } from '../../kits/components/examples.js';
import { renderFlatScreen, wireForPose } from '../../src/web/js/layout/poses.js';
import { measureLayouts } from '../../src/server/layout-measure.js';
import { issueWords } from '../../src/server/layout-requests.js';
import { findBrowser } from '../../src/server/raster.js';

const served = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
register(`data:text/javascript,${encodeURIComponent(`export const resolve = (spec, context, next) => { const map = ${JSON.stringify(served)}; const at = Object.keys(map).find((k) => spec.startsWith(k)); return next(at ? map[at] + spec.slice(at.length) : spec, context); };`)}`);
const { howText, issueText } = await import('../../src/web/js/layout/check-words.js');
let noBrowser = false;
try { findBrowser(); } catch (error) { noBrowser = error.message; }

// A screen with no bar, its first control a full-width button along the top: under the inner camera.
const start = { id: 'start', name: 'Start', states: [{ target: 'duo', state: 'vertical-controls', screen: { body: [{ t: 'button', id: 'start-button', label: 'Start', kind: 'primary' }] } }] };
const layout = { screens: [...EXAMPLES.screens, start], parts: [{ id: 'start-button', name: 'Start button' }, { id: 'save-habit', name: 'Save' }] };
const record = { stage: { layout }, choices: {}, facts: {}, slice: {}, thin: {}, extra: { decisions: [], options: {} } };
const measure = async (states) => (await measureLayouts(record, { targets: [{ id: 'duo', states }] }, [layout]))[0];
const sheetGeometry = (html) => /class="wf-sheet[^"]*"[^>]*style="([^"]+)"/.exec(html)[1];

test('a control under a camera in a shipped pose is an issue that names the screen, pose and control, Guides off', { skip: noBrowser, timeout: 60000 }, async () => {
  // Vertical controls is the one pose where the inner camera is reserved. It draws Guides by itself; the check draws
  // none and reads the camera from the kit.
  const report = await measure(['vertical-controls']);
  const issue = report.issues.find((item) => item.kind === 'reserved' && item.part === 'start-button');
  assert.ok(issue, JSON.stringify(report.issues));
  assert.equal(issue.screen, 'start');
  assert.deepEqual(issue.affected, ['duo/vertical-controls']);
  assert.equal(issue.cutout, 'inner camera');
  assert.deepEqual(issueText(layout, issue), {
    title: 'Start button is under the inner camera',
    body: 'The device keeps this spot for its inner camera, so Start button cannot be tapped there. On Start, iPhone Duo Vertical controls.',
  });
  assert.equal(issueWords(issue, record), 'Start button sits under the inner camera on Start (duo/vertical-controls). Move it clear of that spot.');
  assert.match(howText(report.devices), /no control sits under a camera/);
});

test('the New habit sheet keeps Save clear of the inner camera in Vertical controls', { skip: noBrowser, timeout: 60000 }, async () => {
  const report = await measure(['vertical-controls']);
  assert.deepEqual(report.issues.filter((item) => item.kind === 'reserved' && item.screen === 'new-habit'), []);
});

test('Open, portrait and Open, landscape do not count the inner camera, and draw their sheets as before', { skip: noBrowser, timeout: 60000 }, async () => {
  const report = await measure(['open-portrait', 'open-landscape']);
  assert.deepEqual(report.issues.filter((item) => item.kind === 'reserved'), []);
  // The sheets where ccb9c3d drew them, before PL-011.
  const skip = GALLERY.find((item) => item.title === 'Medium sheet').screen;
  assert.equal(sheetGeometry(renderFlatScreen('duo', 'open-portrait', skip).html),
    'left:calc(54.5*var(--wp));top:calc(210.7*var(--wp));width:calc(560*var(--wp));height:calc(551.6*var(--wp))');
  const habit = layout.screens.find((screen) => screen.id === 'new-habit');
  assert.equal(sheetGeometry(renderFlatScreen('duo', 'open-landscape', wireForPose(layout, habit, 'duo', 'open-landscape').wire).html),
    'left:calc(195.5*var(--wp));top:calc(30*var(--wp));width:calc(560*var(--wp));height:calc(599*var(--wp))');
});
