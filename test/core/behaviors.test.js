// PL-195: a layout says how its parts move as the person scrolls. The behaviors are layout data on the drawn screen,
// drawn as a still with a quiet marker, checked when an agent draws them, and described in the written spec.
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import test from 'node:test';

import { behaviorsOf, behaviorSentence, describeBehavior, scrollRange } from '../../src/core/behaviors.js';
import * as R from '../../src/core/record.js';
import { renderBrief, renderSpec } from '../../src/core/render.js';
import { checkStage } from '../../src/core/validate.js';
import { composeOver, renderFrame, renderScreen } from '../../src/core/wire.js';
import { DV } from '../../kits/devices/devices.js';
import { PROFILE } from './behavior-fixture.js';

const load = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url)));


test('behaviors are cleaned to known kinds on named parts, one per part, with the numbers each needs', () => {
  assert.deepEqual(behaviorsOf({ behaviors: [
    { part: 'hero', kind: 'collapse-on-scroll', from: 280, to: 64 },
    { part: 'hero', kind: 'sticky' },
    { part: 'chips', kind: 'sticky' },
    { part: 'cover', kind: 'parallax' },
    { part: 'top', kind: 'show-on-scroll' },
    { part: 'x', kind: 'wiggle' },
    { kind: 'sticky' },
    'sticky',
  ] }), [
    { part: 'hero', kind: 'collapse-on-scroll', from: 280, to: 64 },
    { part: 'chips', kind: 'sticky' },
    { part: 'cover', kind: 'parallax', rate: 0.5 },
    { part: 'top', kind: 'show-on-scroll', at: 120 },
  ]);
  assert.deepEqual(behaviorsOf({}), []);
  assert.deepEqual(behaviorsOf(null), []);
});

test('each behavior says its trigger and its start and end states in words', () => {
  const collapse = describeBehavior({ kind: 'collapse-on-scroll', from: 280, to: 64 });
  assert.equal(collapse.label, 'shrinks on scroll');
  assert.match(collapse.trigger, /^Scroll down/);
  assert.equal(collapse.start, '280 pt tall');
  assert.match(collapse.end, /^64 pt tall, pinned to the top as a compact bar/);
  assert.equal(collapse.distance, 'Over the first 216 pt of scroll');
  const hide = describeBehavior({ kind: 'hide-on-scroll' });
  assert.equal(hide.name, 'Hide on scroll down, show on scroll up');
  assert.equal(hide.start, 'Shown');
  assert.match(hide.end, /^Hidden/);
  assert.equal(behaviorSentence({ kind: 'sticky', part: 'chips' }, 'Filter chips'),
    'Filter chips: Sticky. Trigger: Scroll down. Start: In place in the content. End: Pinned to the top edge while the content scrolls under it. From the moment it reaches the top edge.');
  assert.ok(scrollRange([{ kind: 'collapse-on-scroll', from: 280, to: 64 }]) > 216, 'a player scrolls far enough to reach the end state');
});

test('the still draws each behavior on its part with a quiet marker, and the floating button carries its own', () => {
  const html = renderFrame('iphone', 'portrait', PROFILE, { library: { ids: ['fab'], kit: null, target: 'iphone' } });
  const hero = html.match(/<div class="wf-image"[^>]*data-part="profile-header"[^>]*>/)[0];
  assert.match(hero, /data-wf-behavior="collapse-on-scroll"/);
  assert.match(hero, /--wf-from:280;--wf-to:64"/);
  const fab = html.match(/<div [^>]*data-library-component="fab"[^>]*>/)[0];
  assert.match(fab, /data-wf-behavior="hide-on-scroll"/);
  assert.equal((html.match(/class="wf-behave"/g) ?? []).length, 2);
  assert.match(html, /<span>shrinks on scroll<\/span>/);
  assert.match(html, /<span>hides on scroll<\/span>/);
  assert.doesNotMatch(renderFrame('iphone', 'portrait', { ...PROFILE, behaviors: undefined }), /wf-behave|data-wf-behavior/, 'a screen without behaviors is drawn as before');
  // The navigation bar and the tab bar can carry one too, and the flat screen draws them.
  const bars = renderScreen({ nav: { title: 'Feed' }, tabs: { items: [{ label: 'Feed' }, { label: 'Me' }], active: 0 }, body: [], behaviors: [{ part: 'nav', kind: 'hide-on-scroll' }, { part: 'tabs', kind: 'hide-on-scroll' }] });
  assert.match(bars, /class="wf-edge" data-wf-behavior="hide-on-scroll" data-wf-edge="top"/);
  assert.match(bars, /class="wf-tabslot" data-wf-behavior="hide-on-scroll" data-wf-edge="bottom"/);
  // A sheet over the profile does not scroll the profile beneath it.
  assert.equal(composeOver({ over: 'profile', sheet: { title: 'New run', body: [] } }, PROFILE).behaviors, undefined);
});

test('the wireframe shape takes behaviors, and a check holds each to a part on the screen with the numbers it needs', () => {
  const record = load('habit-record');
  const layout = structuredClone(record.stage.layout);
  const today = layout.screens[0].states[0].screen;
  today.body.unshift({ t: 'image', id: 'week-hero', label: 'This week' });
  layout.screens[0].library = ['fab'];
  layout.parts.push({ id: 'week-hero', name: 'Week hero', node: 'image', built_with: 'Image header', footing: 'assumed' });
  const problems = (behaviors) => {
    today.behaviors = behaviors;
    return checkStage('layout', layout, { record }).filter((p) => /behaviors/.test(`${p.path} ${p.msg ?? p.message ?? ''}`))
      .map((p) => ({ path: p.path, message: p.msg ?? p.message }));
  };
  assert.deepEqual(problems([{ part: 'week-hero', kind: 'collapse-on-scroll', from: 280, to: 64 }, { part: 'fab', kind: 'hide-on-scroll' }, { part: 'nav', kind: 'hide-on-scroll' }]), []);
  const wrong = problems([{ part: 'nowhere', kind: 'sticky' }, { part: 'week-hero', kind: 'collapse-on-scroll', from: 200 }, { part: 'week-hero', kind: 'sticky' }]);
  assert.ok(wrong.some((p) => /no part "nowhere"/.test(p.message)), JSON.stringify(wrong));
  assert.ok(wrong.some((p) => /give "from" and "to"/.test(p.message)));
  assert.ok(wrong.some((p) => /one behavior/.test(p.message)));
  assert.ok(problems([{ part: 'week-hero', kind: 'wiggle' }]).length, 'an unknown kind is refused');
  // The floating button is the library's: the screen lists it, so it is drawn where the platform floats it.
  layout.screens[0].library = [];
  assert.ok(problems([{ part: 'fab', kind: 'hide-on-scroll' }]).some((p) => /list it in this screen's "library"/.test(p.message)));
  layout.screens[0].library = ['fab'];
  assert.deepEqual(problems([{ part: 'fab', kind: 'hide-on-scroll' }]), []);
});

test('the layout agent is told the behaviors and when an app of this kind uses them', () => {
  const wire = readFileSync(new URL('../../guidance/wire.md', import.meta.url), 'utf8');
  for (const kind of ['collapse-on-scroll', 'hide-on-scroll', 'show-on-scroll', 'sticky', 'parallax']) assert.ok(wire.includes(`\`${kind}\``), kind);
  assert.match(wire, /profile or detail header that collapses/);
  assert.match(readFileSync(new URL('../../guidance/stages/layout.md', import.meta.url), 'utf8'), /\*\*Motion\.\*\*.*`behaviors`/);
});

test('a profile screen drawn with a collapsing header keeps it in the layout data, and the spec describes it for the builder', () => {
  // The fake layout agent's reply for a brief about a profile screen: the header collapses, stored on the drawn screen.
  const record = load('habit-record');
  const detail = record.stage.layout.screens.find((s) => s.id === 'habit-detail');
  const drawn = detail.states.find((s) => s.target === 'iphone').screen;
  drawn.body.unshift({ t: 'image', id: 'profile-header', label: 'Profile header' });
  drawn.behaviors = [{ part: 'profile-header', kind: 'collapse-on-scroll', from: 280, to: 64 }];
  record.stage.layout.parts.push({ id: 'profile-header', name: 'Profile header', node: 'image', built_with: 'Collapsing header', footing: 'assumed' });
  const saved = JSON.parse(JSON.stringify(record));
  assert.deepEqual(saved.stage.layout.screens.find((s) => s.id === 'habit-detail').states.find((s) => s.target === 'iphone').screen.behaviors,
    [{ part: 'profile-header', kind: 'collapse-on-scroll', from: 280, to: 64 }]);

  const project = { ...load('habit-project'), kit: null };
  const spec = renderSpec(saved, project);
  const section = spec.slice(spec.indexOf('## Scroll and motion'));
  assert.ok(spec.includes('## Scroll and motion'), 'the spec has the behaviors section');
  assert.match(section, /Profile header: Collapse on scroll\. Trigger: Scroll down; scrolling back up reverses it\. Start: 280 pt tall\. End: 64 pt tall, pinned to the top as a compact bar\. Over the first 216 pt of scroll\./);
  assert.match(section, /Drawn in iphone\/portrait\./, 'a behavior drawn in only some poses names them');
  assert.match(renderBrief(saved, project), /## Scroll and motion/);
  assert.doesNotMatch(renderSpec(load('habit-record'), project), /Scroll and motion/, 'a layout without behaviors adds nothing');
  assert.ok(R.wirePartIds(drawn).includes('profile-header'));
});

// ---------- PL-207: follow-ups from the PL-195 run and review ----------

test('a bar only hides or shows on scroll, and a wide state with panes takes a nav behavior on its first pane nav', () => {
  const record = load('habit-record');
  const layout = structuredClone(record.stage.layout);
  const today = layout.screens[0].states[0].screen;
  today.tabs = { items: [{ label: 'Today' }, { label: 'Stats' }], active: 0 };
  const problems = (screen, behaviors) => {
    screen.behaviors = behaviors;
    return checkStage('layout', layout, { record }).filter((p) => /behaviors/.test(p.path)).map((p) => `${p.path}: ${p.msg ?? p.message}`);
  };
  assert.deepEqual(problems(today, [{ part: 'nav', kind: 'hide-on-scroll' }, { part: 'tabs', kind: 'show-on-scroll', at: 40 }]), []);
  for (const kind of ['sticky', 'collapse-on-scroll', 'parallax']) {
    const wrong = problems(today, [{ part: 'nav', kind, from: 120, to: 64 }, { part: 'tabs', kind, from: 120, to: 64 }]);
    assert.equal(wrong.length, 2, `${kind}: ${JSON.stringify(wrong)}`);
    assert.match(wrong[0], /behaviors\[0\]\.kind: the navigation bar can only "hide-on-scroll" or "show-on-scroll"/);
    assert.match(wrong[1], /behaviors\[1\]\.kind: the tab bar can only/);
  }
  today.behaviors = undefined;
  delete today.tabs;

  // A wide state: two panes, each with its own nav, and no screen nav.
  const wide = {
    panes: [
      { id: 'list-pane', w: '1/3', role: 'sidebar', nav: { title: 'Habits' }, body: [{ t: 'list', id: 'habit-list', c: [{ t: 'row', title: 'Run' }] }] },
      { id: 'detail-pane', w: '2/3', role: 'detail', nav: { title: 'Run' }, body: [{ t: 'button', id: 'log-run', label: 'Log run', kind: 'primary' }] },
    ],
  };
  layout.screens[0].states.push({ target: 'ipad', state: 'landscape', screen: wide });
  assert.deepEqual(problems(wide, [{ part: 'nav', kind: 'hide-on-scroll' }]), []);
  const html = renderFrame('ipad', 'landscape', wide);
  const navs = html.match(/<div class="wf-edge"[^>]*>/g);
  assert.equal(navs.length, 2);
  assert.match(navs[0], /data-wf-behavior="hide-on-scroll" data-wf-edge="top"/, 'the first pane nav carries it, with its marker');
  assert.doesNotMatch(navs[1], /data-wf-behavior/);
  assert.equal((html.match(/class="wf-behave"/g) ?? []).length, 1);
  // Without panes navs there is still nothing to move.
  const bare = { panes: wide.panes.map(({ nav, ...p }) => p) };
  layout.screens[0].states[1].screen = bare;
  assert.ok(problems(bare, [{ part: 'nav', kind: 'hide-on-scroll' }]).some((p) => /no part "nav"/.test(p)));
});

test('the spec states the collapse distance the drawing plays: from the height the layout check measured', () => {
  const record = load('habit-record');
  const detail = record.stage.layout.screens.find((s) => s.id === 'habit-detail');
  const drawn = detail.states.find((s) => s.target === 'iphone').screen;
  drawn.body.unshift({ t: 'image', id: 'profile-header', label: 'Profile header' });
  drawn.behaviors = [{ part: 'profile-header', kind: 'collapse-on-scroll', from: 280, to: 64 }];
  record.stage.layout.parts.push({ id: 'profile-header', name: 'Profile header', node: 'image', built_with: 'Collapsing header', footing: 'assumed' });
  const project = { ...load('habit-project'), kit: null };
  const motion = () => renderSpec(record, project).split('## Scroll and motion')[1];
  assert.match(motion(), /Start: 280 pt tall\. End: 64 pt tall, pinned to the top as a compact bar\. Over the first 216 pt of scroll\./, 'not measured yet: the stated numbers');
  // The browser layout check measured the header drawn 320 points tall, so it collapses over 256 points.
  record.stage.layout.studio = { check: { states: 1, issues: [], notes: [], drawn: [{ screen: 'habit-detail', target: 'iphone', state: 'portrait', part: 'profile-header', height: 320 }] } };
  assert.match(motion(), /Profile header: Collapse on scroll\. Trigger: Scroll down; scrolling back up reverses it\. Start: 320 pt tall as drawn \(stated 280 pt\)\. End: 64 pt tall, pinned to the top as a compact bar\. Over the first 256 pt of scroll\./);
  // Drawn at its stated height, or measured on another screen: the stated numbers stand.
  record.stage.layout.studio.check.drawn[0].height = 280;
  assert.match(motion(), /Start: 280 pt tall\. .* Over the first 216 pt of scroll\./);
  record.stage.layout.studio.check.drawn[0] = { screen: 'today', target: 'iphone', state: 'portrait', part: 'profile-header', height: 400 };
  assert.match(motion(), /Over the first 216 pt of scroll\./);
});

// Each frame below, drawn by the code just before PL-195 (a05701c^), hashed. Records drawn before PL-195 have no
// behaviors, and they still draw to these exact bytes. If a later change means to redraw old records, it updates
// this fixture and says so in its commit.
test('records drawn before PL-195 draw byte for byte as they did before it, on every device and pose', () => {
  const before = JSON.parse(readFileSync(new URL('./fixtures/frames-before-pl195.json', import.meta.url)));
  const record = load('habit-record');
  const screens = record.stage.layout.screens.flatMap((s) => s.states.filter((st) => st.screen).map((st) => [`${s.id} as ${st.target}/${st.state}`, st.screen]));
  screens.push(['wide', { panes: [
    { id: 'list-pane', w: '1/3', role: 'sidebar', nav: { title: 'Habits' }, body: [{ t: 'list', id: 'habits', c: [{ t: 'row', title: 'Run' }] }] },
    { id: 'detail-pane', w: '2/3', nav: { title: 'Run', back: 'Habits' }, body: [{ t: 'image', id: 'hero', label: 'Hero' }, { t: 'button', id: 'go', label: 'Start', kind: 'primary' }] },
  ] }]);
  screens.push(['tabs', { nav: { title: 'Feed' }, tabs: { items: [{ label: 'Feed' }, { label: 'Me' }], active: 0 }, body: [{ t: 'image', id: 'cover', label: 'Cover' }] }]);
  const now = {};
  for (const t of DV.targets) for (const st of t.states) for (const [id, screen] of screens) for (const fab of [false, true]) {
    const html = renderFrame(t.id, st.id, screen, fab ? { library: { ids: ['fab'], kit: null, target: t.id } } : {});
    now[`${t.id}/${st.id} ${id}${fab ? ' +fab' : ''}`] = createHash('sha256').update(html).digest('hex').slice(0, 16);
  }
  assert.ok(Object.keys(before).length > 400);
  assert.deepEqual(Object.keys(now).filter((key) => now[key] !== before[key]), [], 'these frames draw differently than before PL-195');
});

test('a flow can start from a library pattern the screen lists, such as its floating button', () => {
  const record = load('habit-record');
  const layout = structuredClone(record.stage.layout);
  layout.flows.push({ from: 'today', action: 'Tap the add button', to: 'habit-form', part: 'fab' });
  const problems = () => checkStage('layout', layout, { record }).filter((p) => /^flows/.test(p.path)).map((p) => `${p.path}: ${p.msg ?? p.message}`);
  assert.deepEqual(problems().filter((p) => /flows\[2\]\.part/.test(p)), [`flows[2].part: "fab" is not drawn on "today"`], 'not listed on the screen: not drawn');
  layout.screens[0].library = ['fab'];
  assert.deepEqual(problems(), []);
  // The prototype marks the floating button as the control the flow starts from, only where a flow does.
  const screen = layout.screens[0].states[0].screen;
  const library = { ids: ['fab'], kit: null, target: 'iphone' };
  const tapped = renderFrame('iphone', 'portrait', { ...screen, studioTaps: ['fab'] }, { library });
  assert.match(tapped, /<div class="lbc [^"]*" data-library-component="fab" data-part="fab" data-wf-tap /);
  assert.doesNotMatch(renderFrame('iphone', 'portrait', screen, { library }), /data-part="fab"/);
  assert.match(readFileSync(new URL('../../guidance/wire.md', import.meta.url), 'utf8'), /give the behavior, or a flow that starts from it, `"part": "fab"`/);
});
