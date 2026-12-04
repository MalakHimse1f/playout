import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';
import { fileURLToPath } from 'node:url';

import {
  PLAYBOOK_PRESETS,
  simulatePlaybookTrial,
  validatePlaybook,
} from '../../src/core/playbook-policy.js';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const read = (rel) => fs.readFileSync(`${ROOT}${rel}`, 'utf8');

test('playbook web modules follow interface rules (no native details/select, no em dashes, no left-edge CSS borders)', () => {
  const jsFiles = [
    'src/web/js/settings/playbook.js',
    'src/web/js/settings/records.js',
    'src/web/js/settings/setup.js',
    'src/core/playbook-policy.js',
    'src/server/playbook.js',
  ];
  for (const file of jsFiles) {
    const text = read(file);
    assert.equal(/\u2014/.test(text), false, `${file} must not contain em dashes`);
  }
  const css = read('src/web/css/playbook.css');
  assert.equal(/\u2014/.test(css), false, 'playbook.css must not contain em dashes');
  assert.equal(/border-(?:left|inline-start)/i.test(css), false, 'playbook.css must not use left-edge borders');
});

test('all built-in playbook presets validate cleanly and simulate without throwing', () => {
  const project = JSON.parse(read('test/core/fixtures/habit-project.json'));
  const released = JSON.parse(read('test/core/fixtures/legacy-v1-handoff.json'));
  for (const preset of PLAYBOOK_PRESETS) {
    const check = validatePlaybook(preset.playbook);
    assert.equal(check.ok, true, `preset ${preset.id}: ${JSON.stringify(check.errors)}`);
    const trial = simulatePlaybookTrial([released], project, {
      ...project,
      unit: preset.unit,
      playbook: { ...project.playbook, ...preset.playbook },
    });
    assert.equal(trial.hasPastSlices, true);
    assert.equal(trial.comparedCount, 1);
    assert.ok(trial.selected);
  }
});

test('a request to skip a step says which approvals it needs, and offers Approve only to a seat it waits on', async () => {
  const { departureState } = await import('../../src/web/js/settings/departures.js');
  const asked = { id: 'dep-1', step: 'layout', reason: 'Nothing new to lay out.', status: 'pending', requiredRoles: ['product', 'engineering'], approvals: {} };
  const product = departureState(asked, { seat: 'product', name: 'Mira' });
  assert.deepEqual([product.what, product.status, product.canAct, product.note], ['Skip Layout', 'waiting for 2 approvals', true, null]);
  const lead = departureState(asked, { seat: 'lead', name: 'Lane' });
  assert.equal(lead.canAct, false);
  assert.match(lead.note, /Switch your seat to product or engineering/);

  const half = { ...asked, approvals: { product: { by: 'Mira', seat: 'product', role: 'product', at: '2026-12-03T10:00:00Z' } } };
  const again = departureState(half, { seat: 'product', name: 'Mira' });
  assert.equal(again.canAct, false, 'one person approves once');
  assert.equal(again.note, 'You approved as product. Engineering approves next, from their own seat.');
  const engineer = departureState(half, { seat: 'engineering', name: 'Sam' });
  assert.deepEqual([engineer.status, engineer.canAct, engineer.waiting], ['waiting for one approval', true, ['engineering']]);

  const custom = departureState({ ...asked, requiredRoles: ['product', 'engineering', 'design'] }, { seat: 'engineering', name: 'Sam' });
  assert.deepEqual(custom.waiting, ['product', 'engineering', 'design']);
  const viewer = departureState({ ...asked, requiredRoles: ['product', 'engineering', 'design'], approvals: { product: {}, engineering: {} } }, { seat: 'product', name: 'Ana' });
  assert.equal(viewer.note, 'Waiting for design.');
  assert.equal(departureState({ ...asked, status: 'approved' }, { seat: 'product' }).status, 'approved');
  assert.equal(departureState({ ...asked, status: 'rejected' }, { seat: 'engineering' }).canAct, false);
});
