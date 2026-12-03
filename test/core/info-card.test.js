// The longer information card (SPEC.md 7.16, lines 598-604).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { buildInfoCard } from '../../src/core/info-card.js';
import * as R from '../../src/core/record.js';
import { checkStage } from '../../src/core/validate.js';

const project = JSON.parse(readFileSync(new URL('./fixtures/habit-project.json', import.meta.url)));
const baseRecord = JSON.parse(readFileSync(new URL('./fixtures/habit-record.json', import.meta.url)));

test('buildInfoCard covers every SPEC 7.16 line with honest fallbacks on legacy ground output', () => {
  const card = buildInfoCard(baseRecord, project);
  const keys = card.lines.map((l) => l.key);
  assert.deepEqual(keys, [
    'targets', 'catalog', 'navigation', 'existing_screens',
    'text_size', 'rtl', 'longest_language',
    'brand', 'design_system', 'accessibility',
  ]);
  const byKey = Object.fromEntries(card.lines.map((l) => [l.key, l]));
  assert.match(byKey.targets.value, /iPhone 17.*iOS 27/);
  assert.equal(byKey.text_size.footing, 'assumed');
  assert.equal(byKey.rtl.footing, 'assumed');
  assert.equal(byKey.longest_language.footing, 'assumed');
  assert.equal(byKey.brand.footing, 'assumed');
  assert.equal(byKey.accessibility.footing, 'assumed');
  assert.equal(card.counts.read + card.counts.stated + card.counts.assumed, card.lines.length);
});

test('buildInfoCard, validate, and assumptions handle structured ground supports, fixed, and existing_screens', () => {
  const record = structuredClone(baseRecord);
  record.stage.ground.existing_screens = [
    { name: 'Today', layout: 'Inset grouped list under large title', footing: 'read', ref: 'Sources/TodayView.swift' },
  ];
  record.stage.ground.supports = {
    text_size: { v: 'Dynamic Type up to AX3', footing: 'stated', ref: 'PROJECT.md' },
    rtl: { v: 'Supported (Arabic and Hebrew)', footing: 'read', ref: 'Info.plist' },
    longest_language: { v: 'German (+30% label width)', footing: 'assumed' },
  };
  record.stage.ground.fixed = {
    brand: { v: 'Monochrome tokens only', footing: 'stated', ref: 'PROJECT.md' },
    design_system: { v: 'System SDK controls only, no custom components', footing: 'stated', ref: 'PROJECT.md' },
    accessibility: { v: 'WCAG 2.1 AA, 44 pt minimum tap targets', footing: 'stated', ref: 'AGENTS.md' },
  };

  assert.deepEqual(checkStage('ground', record.stage.ground, { project }), []);

  const card = buildInfoCard(record, project);
  const byKey = Object.fromEntries(card.lines.map((l) => [l.key, l]));
  assert.equal(byKey.existing_screens.footing, 'read');
  assert.equal(byKey.text_size.value, 'Dynamic Type up to AX3');
  assert.equal(byKey.text_size.footing, 'stated');
  assert.equal(byKey.rtl.value, 'Supported (Arabic and Hebrew)');
  assert.equal(byKey.rtl.footing, 'read');
  assert.equal(byKey.longest_language.footing, 'assumed');
  assert.equal(byKey.brand.value, 'Monochrome tokens only');
  assert.equal(byKey.accessibility.value, 'WCAG 2.1 AA, 44 pt minimum tap targets');

  // Assumed lines show up in record assumptions for engineering.
  const assumed = R.assumptions(record);
  assert.ok(assumed.some((a) => a.kind === 'support' && a.id === 'longest_language'));

  // Missing ref on a "read" supports line is caught by validate.js.
  const bad = structuredClone(record.stage.ground);
  delete bad.supports.rtl.ref;
  const problems = checkStage('ground', bad, { project });
  assert.ok(problems.some((p) => p.path === 'supports.rtl.ref'));
});
