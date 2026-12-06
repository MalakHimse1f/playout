// PL-145: one function says which step a feature has reached, Scope and Visual included, and a step the feature's
// playbook skips falls back to the nearest earlier step it reached. The project page's dots and label read it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { settings } from '../server/helpers.js';

const fixture = JSON.parse(fs.readFileSync(new URL('./fixtures/habit-record.json', import.meta.url)));
const directions = JSON.parse(fs.readFileSync(new URL('./fixtures/visual-directions.json', import.meta.url)));
const project = settings();

/** The habit record with only the named stages, every decision chosen, and no hand-off. */
function at(stages, change = (r) => r) {
  const record = structuredClone(fixture);
  record.handoff = null;
  record.stage = Object.fromEntries(Object.entries(record.stage).filter(([k]) => stages.includes(k)));
  return change(record);
}
const ALL = ['ground', 'research', 'facts', 'decisions', 'layout', 'plan'];
const DECIDED = ['ground', 'research', 'facts', 'decisions'];
const withVisual = (r) => Object.assign(r, { visual: { ...structuredClone(directions), by: 'agent', at: '2026-12-05T10:00:00Z', verdicts: {} } });
const oneOpen = (r) => { delete r.choices[R.slicePath(r, 1)[0].id]; return r; };

test('each stage of the record names the step it reached, in order', () => {
  assert.equal(R.currentStep(at([]), project), 'brief');
  assert.equal(R.currentStep(at(['ground', 'research']), project), 'research');
  assert.equal(R.currentStep(at(DECIDED, oneOpen), project), 'decide', 'a decision on the path is still open');
  assert.equal(R.currentStep(at(DECIDED), project), 'scope', 'every decision is chosen: the slice is being scoped');
  assert.equal(R.currentStep(at(DECIDED, withVisual), project), 'visual', 'directions are proposed');
  assert.equal(R.currentStep(at(['ground', 'research', 'facts', 'decisions', 'layout'], withVisual), project), 'layout');
  assert.equal(R.currentStep(at(ALL), project), 'backlog');
  assert.equal(R.currentStep(at(ALL, (r) => Object.assign(r, { handoff: { at: '2026-12-05' } })), project), 'handed-off');
  assert.equal(R.currentStep(at(ALL, (r) => Object.assign(r, { handoff: { at: '2026-12-05', accepted: true } })), project), 'accepted');
});

test('the step named is always one of the feature\'s own steps, so the dots never fall back to Brief', () => {
  const records = [at([]), at(DECIDED, oneOpen), at(DECIDED), at(DECIDED, withVisual), at(ALL), at(ALL, withVisual)];
  for (const record of records) assert.ok(R.effectiveSteps(record, project).includes(R.currentStep(record, project)));
});

test('a skipped step falls back to the nearest earlier step the feature reached', () => {
  const noScope = settings({ playbook: { ...project.playbook, steps: ['brief', 'research', 'decide', 'layout', 'spec', 'backlog'] } });
  assert.equal(R.currentStep(at(DECIDED), noScope), 'decide', 'no Scope: the chosen feature stays on Decide');
  const noLayout = settings({ playbook: { ...project.playbook, steps: ['brief', 'research', 'decide', 'scope', 'spec', 'backlog'] } });
  assert.equal(R.currentStep(at(['ground', 'research', 'facts', 'decisions', 'layout']), noLayout), 'scope', 'screens drawn before Layout was skipped');
  assert.equal(R.currentStep(at(['ground', 'research', 'facts', 'decisions', 'layout'], withVisual), noLayout), 'visual', 'Visual moves before Spec');
  const single = at(DECIDED, (r) => Object.assign(r, { brief: { ...r.brief, mode: 'single' } }));
  assert.ok(!R.effectiveSteps(single, project).includes('scope'));
  assert.equal(R.currentStep(single, project), 'decide', 'one scenario has no Scope');
});

test('the server names a feature\'s step only through currentStep', () => {
  const source = fs.readFileSync(new URL('../../src/server/http.js', import.meta.url), 'utf8');
  assert.ok(source.includes('step: R.currentStep(record, project.settings)'), 'the project\'s features name it');
  assert.ok(!/function stepOf\(record\)/.test(source), 'no second copy of the rule');
});
