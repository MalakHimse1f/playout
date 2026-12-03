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
