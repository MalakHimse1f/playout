import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

import * as R from '../../src/core/record.js';
import { renderBrief, renderOrder, renderSpec } from '../../src/core/render.js';
import { checkStage } from '../../src/core/validate.js';
import { sampleHTML } from '../../src/web/js/visual/sample.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));
const at = '2026-12-05T09:00:00Z';
const agent = { by: 'agent', seat: 'agent', at };
const product = { by: 'Lane', seat: 'product', at };
const visual = load('visual-directions');
const project = { ...load('habit-project'), targets: [{ id: 'iphone', states: ['portrait'] }] };

const early = () => {
  const record = load('habit-record');
  record.stage.ground = { ...record.stage.ground, visual: 'early' };
  return record;
};

test('a concept and an app the ground agent judged early get the visual step before Layout; an established app does not', () => {
  const concept = { ...load('habit-record'), brief: { text: 'Start a habit', size: 'concept', concept: { depth: 'shallow', market: false, primary: 'iphone/portrait' } } };
  assert.deepEqual(R.effectiveSteps(concept, project), ['brief', 'research', 'decide', 'visual', 'layout', 'spec', 'backlog']);
  const steps = R.effectiveSteps(early(), project);
  assert.equal(steps[steps.indexOf('layout') - 1], 'visual');
  const established = load('habit-record');
  established.stage.ground = { ...established.stage.ground, visual: 'established' };
  assert.equal(R.effectiveSteps(established, project).includes('visual'), false);
  assert.equal(R.effectiveSteps(load('habit-record'), project).includes('visual'), false, 'an older ground with no judgment changes nothing');
  const noLayout = { ...project, playbook: { ...project.playbook, steps: ['brief', 'research', 'decide', 'spec'] } };
  assert.deepEqual(R.effectiveSteps(early(), noLayout), ['brief', 'research', 'decide', 'visual', 'spec']);
});

test('directions on the record keep the step after a later ground run calls the app established, so an accepted one can be cleared', () => {
  let record = R.setVisual(early(), visual, agent).record;
  record = R.reviewVisual(record, 'paper', 'accepted', product).record;
  record.stage.ground = { ...record.stage.ground, visual: 'established' };
  assert.equal(R.visualEligible(record), false);
  assert.ok(R.effectiveSteps(record, project).includes('visual'), 'the accepted direction stays in sight');
  assert.match(renderSpec(record, project), /## Visual direction/);
  record = R.reviewVisual(record, 'paper', 'clear', product).record;
  assert.doesNotMatch(renderSpec(record, project), /Visual direction/);
  assert.throws(() => R.setVisual(record, visual, agent), /already has a visual direction/, 'no new directions for an established app');
});

test('the spec version moves when a direction is accepted or switched, and not when one is rejected', () => {
  const proposed = R.setVisual(early(), visual, agent).record;
  const v0 = R.specVersion(proposed, project);
  const rejected = R.reviewVisual(proposed, 'night', 'rejected', product).record;
  assert.equal(R.specVersion(rejected, project), v0);
  const paper = R.reviewVisual(rejected, 'paper', 'accepted', product).record;
  const v1 = R.specVersion(paper, project);
  assert.notEqual(v1, v0);
  const night = R.reviewVisual(paper, 'night', 'accepted', product).record;
  assert.notEqual(R.specVersion(night, project), v1);
  assert.equal(R.specVersion(R.reviewVisual(night, 'night', 'clear', product).record, project), v0);
});

test('one direction is accepted at a time, a rejected one stays out, and only product reviews', () => {
  let record = R.setVisual(early(), visual, agent).record;
  assert.throws(() => R.setVisual(load('habit-record'), visual, agent), /already has a visual direction/);
  assert.throws(() => R.reviewVisual(record, 'paper', 'accepted', { ...product, seat: 'engineering' }), /Only product/);
  assert.throws(() => R.reviewVisual(record, 'nope', 'accepted', product), /no visual direction "nope"/);

  record = R.reviewVisual(record, 'paper', 'accepted', product).record;
  record = R.reviewVisual(record, 'night', 'accepted', product).record;
  assert.equal(R.approvedVisual(record).id, 'night');
  assert.equal(record.visual.verdicts.paper, undefined, 'accepting another leaves the first unreviewed');
  record = R.reviewVisual(record, 'paper', 'rejected', product).record;
  assert.equal(record.visual.verdicts.paper.verdict, 'rejected');
  record = R.reviewVisual(record, 'night', 'clear', product).record;
  assert.equal(R.approvedVisual(record), null);
  assert.doesNotMatch(renderSpec(record, project), /Visual direction/);

  record = R.reviewVisual(record, 'paper', 'accepted', product).record;
  for (const text of [renderSpec(record, project), renderBrief(record, project)]) {
    assert.match(text, /## Visual direction/);
    assert.match(text, /Type title: 28 pt, weight 700, line 34\. iPhone 17: New York\./);
    assert.match(text, /Color: background #faf7f2/);
    assert.match(text, /Shadow card: x 0, y 4, blur 12/);
  }
});

test('directions are checked: one to three approaches, a font per target, the colors and roles the samples need', () => {
  const ctx = { record: early(), project };
  assert.deepEqual(checkStage('visual', visual, ctx), []);
  const bad = structuredClone(visual);
  bad.skills.push({ id: 'a', name: 'A', why: 'x' }, { id: 'b', name: 'B', why: 'x' });
  bad.options[0].tokens.color = bad.options[0].tokens.color.filter((c) => c.name !== 'accent');
  bad.options[0].tokens.type[0].font.push({ target: 'mac', family: 'SF Pro' });
  bad.options[1].tokens.type[0].weight = 750;
  bad.options[1].skills = ['bauhaus'];
  const problems = checkStage('visual', bad, ctx).map((p) => `${p.path}: ${p.msg}`);
  for (const wanted of [/^skills: name one to three/, /options\[0\]\.tokens\.color: add the "accent" color/,
    /options\[0\]\.tokens\.type\[0\]\.font: give one font family per target, in this order: iphone/,
    /options\[1\]\.tokens\.type\[0\]\.weight/, /options\[1\]\.skills: name the approaches/]) {
    assert.ok(problems.some((p) => wanted.test(p)), `${wanted} in ${problems.join('\n')}`);
  }
});

test('directions hold the guide: text reads at 4.5:1 or more on background and surface, and a summary is 30 words or fewer', () => {
  const ctx = { record: early(), project };
  const bad = structuredClone(visual);
  const color = (o, name) => bad.options[o].tokens.color.find((c) => c.name === name);
  color(0, 'text').value = '#9a9a9a';       // grey on near-white: about 2.6:1
  color(1, 'surface').value = '#8a8a88';     // light text on a mid-grey card: about 3.2:1
  bad.options[1].summary = Array.from({ length: 31 }, (_, i) => `word${i}`).join(' ');
  const problems = checkStage('visual', bad, ctx).map((p) => `${p.path}: ${p.msg}`);
  for (const wanted of [/options\[0\]\.tokens\.color: "text" on "background" has contrast 2\.\d+:1; make it 4\.5:1 or more/,
    /options\[0\]\.tokens\.color: "text" on "surface" has contrast 2\.\d+:1/,
    /options\[1\]\.tokens\.color: "text" on "surface" has contrast 3\.\d+:1/,
    /options\[1\]\.summary: is 31 words; keep it to 30 or fewer/]) {
    assert.ok(problems.some((p) => wanted.test(p)), `${wanted} in ${problems.join('\n')}`);
  }
  assert.ok(!problems.some((p) => /options\[1\]\.tokens\.color: "text" on "background"/.test(p)), 'a pair that reads is not named');
  const thirty = structuredClone(visual);
  thirty.options[0].summary = Array.from({ length: 30 }, (_, i) => `word${i}`).join(' ');
  assert.deepEqual(checkStage('visual', thirty, ctx), []);
});

test('a sample is drawn in the device frame with the direction’s tokens: one column on a phone, a sidebar when wide', () => {
  const [paper] = visual.options;
  const phone = sampleHTML(paper, 'iphone', 'portrait');
  assert.match(phone, /class="dv[ "]/);
  assert.match(phone, /background:#faf7f2/);
  assert.match(phone, /'New York',system-ui/);
  assert.match(phone, /Check in/);
  assert.doesNotMatch(phone, /grid-template-columns/);
  const fonts = (family) => ({ ...paper, tokens: { ...paper.tokens, type: paper.tokens.type.map((t) => ({ ...t, font: [{ target: 'mac', family }, { target: 'web', family }] })) } });
  const mac = sampleHTML(fonts('Avenir Next'), 'mac', 'default');
  assert.match(mac, /'Avenir Next',system-ui/);
  assert.match(mac, /data-region="sidebar"[^>]*><div class="vs-sample"[^>]*background:#ffffff/, 'the window’s sidebar lists the places on the surface color');
  assert.doesNotMatch(mac, /grid-template-columns/, 'the window has a sidebar of its own');
  assert.match(sampleHTML(fonts('Inter'), 'web', 'wide'), /grid-template-columns/, 'a wide browser gets one');
  // The brief's words are escaped.
  assert.match(sampleHTML({ ...paper, sample: { ...paper.sample, title: '<b>Today</b>' } }, 'iphone', 'portrait'), /&lt;b&gt;Today/);
});

test('Layout never draws with a direction: no layout file reads the samples or the accepted tokens', () => {
  const dirs = ['../../src/web/js/layout/', '../../src/web/js/steps/'];
  for (const dir of dirs) {
    for (const name of readdirSync(new URL(dir, import.meta.url))) {
      if (name === 'visual.js' || !name.endsWith('.js')) continue;
      const text = readFileSync(new URL(`${dir}${name}`, import.meta.url), 'utf8');
      assert.doesNotMatch(text, /visual\/sample\.js|approvedVisual|\.visual\b/, `${dir}${name}`);
    }
  }
  assert.doesNotMatch(readFileSync(new URL('../../src/core/wire.js', import.meta.url), 'utf8'), /approvedVisual|\.visual\b/);
});

test('an order file for an outside agent lists the accepted direction’s tokens; the built-in build states them once in its prompt', () => {
  let record = R.setVisual(early(), visual, agent).record;
  assert.doesNotMatch(renderOrder(record, project, 'history'), /Visual direction/, 'none until one is accepted');
  record = R.reviewVisual(record, 'paper', 'accepted', product).record;
  const order = renderOrder(record, project, 'history');
  assert.match(order, /## Visual direction\n\nAccepted direction: /);
  assert.match(order, /Type title: 28 pt, weight 700, line 34\. iPhone 17: New York\./);
  assert.match(order, /Color: background #faf7f2/);
  assert.match(order, /Shadow card: x 0, y 4, blur 12/);
  assert.doesNotMatch(renderOrder(record, project, 'history', { forAgent: true }), /Visual direction/);
});

test('PL-147: a font family is validated and kept as a list in the sample', () => {
  const ctx = { record: early(), project };
  const listed = structuredClone(visual);
  listed.options[0].tokens.type[1].font[0].family = '"Inter", sans-serif';
  assert.deepEqual(checkStage('visual', listed, ctx), [], 'a CSS list with a fallback is a usable family');
  const body = sampleHTML(listed.options[0], 'iphone', 'portrait');
  assert.ok(body.includes("'Inter',sans-serif;"), 'the sample draws the list, not one squashed name');
  assert.doesNotMatch(body, /'Inter sans-serif'/);
  const bad = structuredClone(visual);
  bad.options[0].tokens.type[0].font[0].family = 'Inter; color: red';
  bad.options[1].tokens.type[1].font[0].family = 'Inter,, sans-serif';
  const problems = checkStage('visual', bad, ctx).map((p) => `${p.path}: ${p.msg}`);
  assert.ok(problems.some((p) => /^options\[0\]\.tokens\.type\[0\]\.font\[0\]\.family: "Inter; color: red": use only letters/.test(p)), problems.join('\n'));
  assert.ok(problems.some((p) => /^options\[1\]\.tokens\.type\[1\]\.font\[0\]\.family: has an empty name between commas/.test(p)), problems.join('\n'));
});
