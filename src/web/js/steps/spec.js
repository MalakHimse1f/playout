// Spec: one slice written up. The words come from render.js, the same function the export uses, so what
// is on screen is what is exported. This step lays that text out to be read, and adds the wireframes,
// the open comments and the options that were set aside.
// Left: in this document. Center: the document. Right: the ready check, the hand-off, the files.

import { libraryKit, screenLibrary } from '/core/library.js';
import * as R from '/core/record.js';
import { renderSpec } from '/core/render.js';
import { kitLabel } from '/core/kit-checks.js';
import { stateBlock } from '../chrome.js';
import { picker } from '../controls.js';
import { allPass, confirmAccept, confirmHandOff, createSide, dayOf, exportFiles, nextAct, released } from '../layout/handoff.js';
import { jump, takeJump } from '../layout/jump.js';
import { block, fenceBlock, inline, listBlock, outline as readSpec, tableBlock } from '../layout/markdown.js';
import { aboutTemplate, column, columns, fileUrl, frame as drawn, playbookPath, screensFor, sizeOf, wireOf } from '../layout/model.js';
import { targetsOf } from '../layout/poses.js';
import { flatThumb } from '../layout/studio.js';
import { specShown, subjectWords } from '../layout/names.js';
import { compose, threadCard, threadRef, threadsAbout } from '../layout/threads.js';
import { createSpecPane } from '../spec/pane.js';
import { clear, dialog, enter, footingTag, h, icon, keys, plural, popover, reducedMotion, toast } from '../ui.js';
import { isOwnTemplate, templateName } from './common.js';
import { verdictState } from '/core/verdicts.js';
import { api } from '../api.js';
import { gates } from '../backlog/commands.js';
import { startJob } from '../backlog/follow.js';
import { verdictContext, verdictRow } from '../backlog/verdicts.js';

const THUMB = 132;                 // height of a wireframe thumbnail, px
const THUMB_W = 200;               // and its widest: a laptop or desktop browser is narrowed to fit, never cut off
const shownOn = new Map();         // feature id → the target state thumbnails are drawn in

const FOOTINGS = ['read', 'stated', 'assumed'];
const slug = (text) => String(text).toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'section';
const plain = (text) => String(text).toLowerCase().replace(/\((system|for now)\)/g, '').replace(/\.$/, '').replace(/\s+/g, ' ').trim();
const anyChoice = (view) => view.scenarios[1].some((s) => s.kind !== 'settled');

/** The line under the spec's title that says which template wrote it. */
const writtenAs = (template) => (isOwnTemplate(template) ? `Written with the team template ${templateName(template)}` : `Written as ${templateName(template)}`);

export default {
  id: 'spec',
  label: 'Spec',

  status(view) {
    if (!view?.has.decisions) return 'empty';
    const { handoff, comments } = view.record;
    if (handoff) return released(handoff) && !comments.some((c) => c.state === 'open') ? 'done' : 'needs you';
    if (allPass(view)) return 'needs you';
    return anyChoice(view) ? 'ready' : 'empty';
  },

  mount(ctx) {
    const { left, center, right, state, actions, frame } = ctx;
    const exported = { busy: false, error: null, same: null, done: false };
    let text = null, failure = null;
    let docKey = '', outKey = '', checkedKey = '';
    let nav = [];                                  // [{ id, title, n, sub, note }]
    let wanted = takeJump('spec');
    let restore = location.hash.slice(1);

    const list = h('div.pane-b');
    const foot = h('div.pane-f', { hidden: true });
    const sub = h('p', 'In this document');
    left.append(h('div.pane-h', h('h2', 'Spec'), sub), list, foot);
    const page = h('article.doc-in.sp');
    const doc = h('div.doc.sp-doc', page);
    center.append(doc);

    const pane = createSpecPane({ host: right, covering, onStep: (id) => markPlaying(id) });
    frame.onCleanup(() => pane.destroy());
    const side = createSide({
      ctx, el: pane.side,
      onComment: (c) => showComment(c),
      onSendBack: () => sendBack(),
      onExport: () => doExport(),
      acts: { handOffNow, acceptNow },
    });

    // ---------- acts ----------
    async function handOffNow() {
      if (await confirmHandOff(actions, state.get().view)) doc.scrollTo({ top: 0, behavior: reducedMotion() ? 'instant' : 'smooth' });
    }

    async function acceptNow() {
      await confirmAccept(actions, state.get().view);
    }

    const decisionChoices = (view) => view.scenarios[1].map((s, i) => ({ ref: s.id, label: `${i + 1}. ${s.title.replace(/\.$/, '')}` }));

    async function sendBack(ref) {
      const s = state.get();
      const choices = decisionChoices(s.view);
      if (!choices.length) return;
      const seat = s.me?.seat;
      const posted = await compose(actions, { choices, ref: ref ?? currentScenario() ?? choices[0].ref, sending: Boolean(s.view.record.handoff) && seat !== 'product' });
      if (posted) {
        const c = state.get().view.record.comments.at(-1);
        toast('Comment posted');
        if (c) setTimeout(() => showComment(c), 80);
      }
    }

    // ---------- verdicts after a build (backlog/verdicts.js) ----------
    function verdicts(s) {
      const has = (path) => (s.feature?.files ?? []).includes(path);
      return verdictContext({
        s, actions,
        live: s.job?.state === 'running' && s.job.kind === 'review' ? s.job : null,
        why: gates(s, null).review?.text ?? null,
        files: { has, url: (path) => fileUrl(s, path) },
        send: async (ids) => { if (await startJob(() => api.review(frame.projectId, frame.featureId, { send: ids }))) jump(frame, 'backlog', { view: 'review' }); },
        change: (id) => sendBack(id),
      });
    }

    async function doExport() {
      if (exported.busy || state.get().me?.owner === false) return;
      exported.busy = true;
      exported.error = null;
      paintSide();
      try {
        const reply = await exportFiles(ctx);
        await actions.refreshFeature();
        exported.same = null;
        exported.done = true;
        checkedKey = '';
        const stale = reply.ordersOutOfDate?.length ?? 0;
        toast(`Exported ${plural(reply.files.length, 'file')}${stale ? `, but ${plural(stale, 'work order file')} could not be written again and ${stale === 1 ? 'is' : 'are'} out of date` : ''}`);
      } catch (error) {
        exported.error = error.message;
        toast(exported.error, { quiet: true, ms: 6000 });
      } finally {
        exported.busy = false;
        paintSide();
        checkExport();
      }
    }

    /** Is what was exported what is on screen? */
    async function checkExport() {
      const s = state.get();
      if (!text || !s.feature?.files.includes('out/spec.md')) return;
      const key = `${text.length}:${s.view.record.updated}:${s.feature.files.length}`;
      if (key === checkedKey) return;
      checkedKey = key;
      try {
        const res = await fetch(fileUrl(s, 'out/spec.md'), { cache: 'no-store' });
        if (!res.ok) return;
        const on = await res.text();
        if (key !== checkedKey) return;
        exported.same = on.replace(/\r\n/g, '\n').trim() === text.trim();
        paintSide();
      } catch { /* the line stays neutral */ }
    }

    // ---------- going to a place ----------
    function goTo(id, { smooth = true, mark = true, flash = false } = {}) {
      const el = page.querySelector(`#${CSS.escape(id)}`);
      if (!el) return false;
      // layout offsets, not the painted box: a section still arriving is scaled and would be measured short
      let top = -18;
      for (let n = el; n && n !== doc; n = n.offsetParent) top += n.offsetTop;
      if (id === 'sp-top') top = 0;
      doc.scrollTo({ top, behavior: smooth && !reducedMotion() ? 'smooth' : 'instant' });
      if (mark) history.replaceState(history.state, '', `${location.pathname}${id === 'sp-top' ? '' : `#${id}`}`);
      if (flash) { el.classList.remove('flash'); void el.offsetWidth; el.classList.add('flash'); }
      return true;
    }

    function showComment(c) {
      const node = page.querySelector(`[data-comment="${CSS.escape(c.id)}"]`);
      if (!node) return;
      node.scrollIntoView({ block: 'center', behavior: reducedMotion() ? 'instant' : 'smooth' });
      node.focus({ preventScroll: true });
      node.classList.remove('flash'); void node.offsetWidth; node.classList.add('flash');
    }

    // ---------- the compiled mock ----------
    /** The current Layout's drawing in the chosen pose and the base screen beneath an overlay. */
    function covering(view, id, on) {
      const settings = state.get().project?.settings;
      if (!R.layoutMatchesChoices(view.record) || (view.record.brief?.concept && !R.conceptLayoutCurrent(view.record, settings))) return null;
      const col = columns(view.record, settings).find((c) => c.target === on?.target && c.state === on?.state);
      if (!col) return null;
      const layout = layoutNow();
      const shown = screensFor(layout, id);
      const scenario = view.scenarios[1].find((item) => item.id === id);
      const action = (text) => plain(text).replace(/^(?:they|the user) /, '');
      const flows = layout.flows ?? [];
      const flow = flows.find((item) => item.scenario === id)
        ?? flows.find((item) => !item.scenario && shown.some(({ id: screen }) => screen === item.to) && action(item.action) === action(scenario?.when ?? ''));
      const destination = shown.find((entry) => entry.id === (flow?.to ?? scenario?.screen));
      for (const entry of destination ? [destination, ...shown.filter((item) => item !== destination)] : shown) {
        const { wire, under } = wireOf(layout, entry, col);
        if (!wire) continue;
        const source = (flow?.to === entry.id && layout.screens.find((item) => item.id === flow.from)) || under;
        const prior = source && wireOf(layout, source, col).wire;
        return {
          target: col.target, state: col.state, screen: wire, under: null,
          library: screenLibrary(layout, entry, col.target),
          ...(prior ? { before: { screen: prior, under: null, library: screenLibrary(layout, source, col.target) } } : {}),
        };
      }
      return null;
    }

    /** The scenario on the mock's stage is outlined in the document. */
    function markPlaying(id) {
      page.dataset.playing = id ?? '';
      for (const el of page.querySelectorAll('.sp-sc')) el.classList.toggle('sp-playing', Boolean(id) && el.dataset.scenario === id);
    }

    page.addEventListener('click', (e) => {
      if (pane.showing() !== 'mock' || e.target.closest('button, a, input, textarea, select, label, [data-comment]')) return;
      const el = e.target.closest('.sp-sc');
      if (el?.dataset.scenario && !String(getSelection())) pane.pick(el.dataset.scenario);
    });

    // ---------- the scenarios of the text, matched to the scenarios of the record ----------
    function matchScenario(view, name, n) {
      const all = view.scenarios[1];
      return all.find((s) => plain(s.title) === plain(name)) ?? (n ? all[n - 1] : null) ?? null;
    }

    // ---------- pieces of the document ----------
    const layoutNow = () => {
      const s = state.get();
      const layout = s.view.record.stage.layout;
      const kit = s.feature?.componentKit;
      return { ...layout, libraryKit: libraryKit(kit), appComponents: s.feature?.layoutComponents, ...(kit?.kit && kit.status !== 'legacy' ? { componentKit: kit.kit } : {}) };
    };
    const thumbCol = () => {
      const s = state.get();
      const all = columns(s.view.record, s.project?.settings);
      return all.find((c) => c.key === shownOn.get(frame.featureId)) ?? all[0] ?? null;
    };

    function thumb(entry, col, caption = true, wide = THUMB_W) {
      const size = sizeOf(col);
      const scale = Math.min(THUMB / size.h, wide / size.w);
      return h('button.sp-thumb', {
        type: 'button', title: `Open ${entry.name} on ${col.name} in Layout`, attrs: { 'aria-label': `${entry.name} on ${col.name}. Open it in Layout` },
        onclick: () => jump(frame, 'layout', { screen: entry.id, state: col.key }),
      }, drawn(layoutNow(), entry, col, scale), caption ? h('span', entry.name) : null);
    }

    /** The state a scenario was drawn in, when its decision names one (a scenario of a wide state) and it ships. */
    function ownColumn(view, scenario) {
      const drawnIn = scenario.kind !== 'settled' && view.decisions.find((d) => d.id === scenario.id)?.drawn_in;
      return drawnIn ? columns(view.record, state.get().project?.settings).find((c) => c.key === drawnIn) ?? null : null;
    }

    function thumbs(view, scenario) {
      const layout = view.record.stage.layout;
      if (!layout || !scenario) return null;
      const own = ownColumn(view, scenario);
      const col = own ?? thumbCol();
      if (!col) return null;
      const screens = screensFor(layout, scenario.id);
      if (!screens.length) return h('p.sp-noscreen', 'No screen shows this scenario.');
      const strip = h('div.sp-thumbs', screens.slice(0, 4).map((e) => thumb(e, col)));
      if (screens.length > 4) {
        const more = h('button.sp-morescreens', { type: 'button' }, `+${screens.length - 4}`, h('span', 'more'));
        more.addEventListener('click', () => { more.replaceWith(...screens.slice(4).map((e) => thumb(e, col))); });
        strip.append(more);
      }
      return own ? [strip, h('p.sp-drawnin', `Shown on ${own.name}, the state this was drawn in.`)] : strip;
    }

    /** "Set aside: a, b": each name opens what that Then would have been. */
    function setAside(view, scenario, value) {
      const d = scenario && view.decisions.find((x) => x.id === scenario.id);
      const others = d?.options.filter((o) => o.id !== scenario.option && o.id !== scenario.standIn) ?? [];
      if (!others.length || others.map((o) => o.name).join(', ') !== value) return inline(value);
      return h('span.sp-aside', others.map((o) => h('button.sp-opt', {
        type: 'button', attrs: { 'aria-haspopup': 'dialog' },
        onclick: (e) => popover(e.currentTarget, h('div.sp-optpop',
          h('div.pop-h', h('b', o.name), 'Set aside. Do not build this.'),
          h('div.pop-b',
            o.then ? h('p', h('span', 'It would have been: '), o.then) : null,
            o.tradeoff ? h('p', h('span', 'Its trade-off: '), o.tradeoff) : null,
            h('button.lk', { type: 'button', onclick: () => frame.go('decide') }, 'See it in Decide'))), { align: 'start' }),
      }, o.name)));
    }

    // A comment can be about several scenarios, as one on a screen is. It is written out under the first of them,
    // and the others point there. `written`: comment id → the scenario that has it in full.
    function scenarioArticle(view, sub, written) {
      const m = /^(\d+)\.\s+(.*)$/.exec(sub.title);
      const n = m ? Number(m[1]) : null;
      let name = m ? m[2] : sub.title;
      const flags = [];
      for (const f of ['for now', 'system']) {
        const at = name.lastIndexOf(` (${f})`);
        if (at >= 0) { flags.unshift(f); name = name.slice(0, at) + name.slice(at + f.length + 3); }
      }
      const s = matchScenario(view, name, n);
      const id = `sp-sc-${slug(s?.id ?? name)}`;
      const body = [];
      for (const b of sub.blocks) {
        if (b.t === 'fence') { body.push(fenceBlock(b)); continue; }
        if (b.t !== 'list') { body.push(block(b)); continue; }
        const choice = [], states = [], rest = [];
        for (const item of b.items) {
          const kv = !item.sub && /^([^:*`]{2,60}?):\s+(.*)$/.exec(item.text);
          if (!kv) rest.push(item);
          else if (/ state$/i.test(kv[1])) states.push(kv);
          else choice.push(kv);
        }
        if (choice.length) body.push(h('dl.sp-why', choice.map(([, k, v]) => [h('dt', k), h(`dd${k === 'Chosen' ? '.chosen' : ''}`, k === 'Set aside' ? setAside(view, s, v) : inline(v))])));
        if (states.length) body.push(h('dl.sp-states', states.map(([, k, v]) => h('div', h('dt', k), h('dd', inline(v))))));
        if (rest.length) body.push(listBlock({ ...b, items: rest }));
      }
      const threads = s ? threadsAbout(view.record, s.id) : [];
      const after = s ? verdictOf(view, s.id) : null;
      const article = h('section.sp-sc', { id, data: { scenario: s?.id } },
        h('header',
          n ? h('i.sp-n', String(n)) : null,
          h('h3', name),
          flags.map((f) => h('span.tag', f === 'for now' ? 'for now' : f)),
          threads.some((c) => c.state === 'open') ? h('span.tag.ink', 'open comment') : null,
          s && view.scenarios[1].includes(s) ? h('button.btn.quiet.sm.sp-play', { type: 'button', title: 'Play this scenario in the mock', onclick: () => pane.play(s.id) }, icon('play'), 'Play') : null,
          s ? h('button.btn.quiet.sm.sp-say', { type: 'button', onclick: () => sendBack(s.id), title: 'Comment on this decision' }, view.record.handoff && state.get().me?.seat !== 'product' ? 'Send back' : 'Comment') : null),
        after ? h('div.sp-vd', h('h4', 'Against the spec'), verdictRow(after, verdicts(state.get()), { title: false })) : null,
        body,
        thumbs(view, s),
        threads.map((c) => {
          const at = written.get(c.id);
          if (at) return threadRef(c, at, id, () => showComment(c));
          written.set(c.id, { n, name });
          return threadCard(ctx, c);
        }));
      return { article, id, n, name, s };
    }

    const items = (section) => section.blocks.filter((b) => b.t === 'list').flatMap((b) => b.items);
    const notLists = (section) => section.blocks.filter((b) => b.t !== 'list').map(block);

    function readySection(section) {
      return [h('ul.sp-readydoc', items(section).map((i) => {
        const m = /^([^:]+):\s+(.*)$/.exec(i.text);
        return h(`li.${i.check ? 'pass' : 'fail'}`, h('i.sp-mark', { attrs: { role: 'img', 'aria-label': i.check ? 'Passes' : 'Does not pass' } }, i.check ? icon('ok') : null),
          h('div', h('b', m ? m[1] : i.text), m ? h('span', { title: m[2] }, m[2]) : null));
      })), notLists(section)];
    }

    function backgroundSection(section) {
      return [notLists(section), h('dl.sp-bg', items(section).map((i) => {
        const m = /^(.*?)\s+\*\*(.+?)\*\*\s+\((.*)\)$/.exec(i.text);
        return m ? h('div', h('dt', m[1]), h('dd', h('b', m[2]), h('small', m[3]))) : h('div', h('dt'), h('dd', inline(i.text)));
      }))];
    }

    function pairSection(section, cls) {
      return [notLists(section), h(`ul.sp-pairs.${cls}`, items(section).map((i) => {
        const m = /^(.*?): (decided against.*|waits in .*|not needed: .*|not a target.*)$/.exec(i.text) ?? /^(.*?): (.*)$/.exec(i.text);
        return h('li', m ? [h('b', inline(m[1])), h('span', inline(m[2]))] : h('span', inline(i.text)));
      }))];
    }

    /** The spec names target poses by id, for agents ("web/laptop"); a person reads the device and pose. */
    const named = (text) => text.replace(/\b([a-z][a-z0-9-]*)\/([a-z0-9][a-z0-9-]*)\b/g, (whole, target, pose) => {
      const c = column({ target, state: pose });
      return c.ok ? c.name : whole;
    });

    function layoutSection(view, section) {
      const layout = view.record.stage.layout;
      const col = layout && thumbCol();
      const found = [], rest = [];
      for (const i of items(section)) {
        const entry = layout?.screens.find((x) => i.text.startsWith(`${x.name} (${x.route}): `));
        if (!entry || !col) rest.push(i);
        else found.push({ entry, states: i.text.slice(`${entry.name} (${entry.route}): `.length) });
      }
      // when every screen is drawn for the same states, that line is said once
      const shared = found.length > 1 && found.every((x) => x.states === found[0].states) ? named(found[0].states) : null;
      const cards = found.map(({ entry, states }) => h('li', thumb(entry, col, false, 132), h('b', entry.name), h('code', { title: entry.route }, entry.route), shared ? null : h('small', named(states))));
      const others = section.blocks.filter((b) => b.t !== 'list').map((b) => (b.t === 'table'
        ? h('div.sp-parts', tableBlock(b, (value) => (FOOTINGS.includes(value) ? footingTag(value) : inline(value))))
        : block(b)));
      const current = state.get();
      const devices = targetsOf(columns(view.record, current.project?.settings));
      const first = found[0]?.entry;
      const gallery = first && devices.length > 1 ? h('ul.sp-screens', devices.map((device) => h('li', h('button.sp-thumb', {
        type: 'button', title: `Open ${device.name} in Layout`, onclick: () => jump(frame, 'layout', { screen: first.id, state: `${device.id}/${device.defaultState}` }),
      }, flatThumb(layoutNow(), first, device.id, device.defaultState, 125, 84)), h('b', device.name)))) : null;
      return [shared ? h('p.md-p', `Each screen is drawn for ${shared}.`) : null, cards.length ? h('ul.sp-screens', cards) : null,
        gallery, rest.length ? listBlock({ ordered: false, items: rest }) : null, others];
    }

    function settledSection(section) {
      return [notLists(section), h('ul.sp-settled', items(section).map((i) => {
        const m = /^(.*)\s+\(([^()]*(?:\([^()]*\))?[^()]*),\s+(read|stated|assumed)\)$/.exec(i.text);
        return h('li', m ? [footingTag(m[3]), h('div', h('span', inline(m[1])), h('small', m[2]))] : [h('i'), h('div', h('span', inline(i.text)))]);
      }))];
    }

    function confirmSection(section) {
      return [notLists(section), h('ul.sp-confirm', items(section).map((i) => {
        const m = /^(.*) for: (.*)$/.exec(i.text);
        return h('li', m ? [h('span', m[2]), h('code', m[1])] : h('span', inline(i.text)));
      }))];
    }

    // ---------- the document ----------
    // The verdict on a scenario once the slice is built or was reviewed, else null.
    let after = null;
    const verdictOf = (view, id) => {
      after ??= verdictState(view.record);
      return after.built || after.verdicts ? after.items.find((x) => x.id === id) ?? null : null;
    };

    function buildDoc(view) {
      after = null;
      const record = view.record;
      const spec = readSpec(specShown(record, text));
      nav = [{ id: 'sp-top', title: record.title }];
      const intro = spec.intro.slice();
      const take = (test) => {
        const i = intro.findIndex((b) => b.t === 'p' && test(b.text));
        return i >= 0 ? intro.splice(i, 1)[0].text : null;
      };
      const summary = intro[0]?.t === 'p' && !intro[0].text.startsWith('**') ? intro.shift().text : null;
      const status = take((t) => t.startsWith('**'));
      const handed = take((t) => t.startsWith('Handed off by'));
      const measure = take((t) => t.startsWith('Works if:'));

      const sections = [], seen = new Set();
      let building = 0, against = 0, confirm = 0;
      const jumps = {};
      const written = new Map();
      for (const section of spec.sections) {
        let id = `sp-${slug(section.title)}`;
        while (seen.has(id)) id += '-2';
        seen.add(id);
        const title = section.title;
        let body, n = items(section).length || null;
        const item = { id, title };
        nav.push(item);
        if (title === 'Ready check') body = readySection(section);
        else if (title === 'Background') body = backgroundSection(section);
        else if (/^Out of scope/.test(title)) { body = pairSection(section, 'out'); against = items(section).length; jumps.out = id; }
        else if (/already decided$/.test(title) || title === 'Not decided') body = pairSection(section, 'later');
        else if (title === 'Layouts and components') { body = layoutSection(view, section); n = view.record.stage.layout?.screens.length ?? n; }
        else if (title === 'Settled by convention') body = settledSection(section);
        else if (title === 'For engineering to confirm') { body = confirmSection(section); confirm = items(section).length; jumps.confirm = id; }
        else body = section.blocks.map(block);
        const subs = section.subs.map((sub) => {
          if (!/^Scenarios/.test(title) && !/^\d+\.\s/.test(sub.title)) return h('div.sp-sub', h('h3', sub.title), sub.blocks.map(block));
          const a = scenarioArticle(view, sub, written);
          building += 1;
          jumps.scenarios ??= a.id;
          const option = a.s?.option ? view.decisions.find((d) => d.id === a.s.id)?.options.find((o) => o.id === a.s.option)?.name : null;
          nav.push({ id: a.id, title: a.name, num: a.n, sub: true, note: option, open: a.s && threadsAbout(record, a.s.id).some((c) => c.state === 'open'), ref: a.s?.id });
          return a.article;
        });
        if (subs.length) n = subs.length;
        item.n = n;
        sections.push(h(`section.sp-sec.${slug(title)}`, { id, data: { nav: id } }, h('h2', title, n ? h('em', String(n)) : null), body, subs));
      }

      // comments that sit on no scenario of the text
      const shownRefs = new Set(nav.map((x) => x.ref).filter(Boolean));
      const elsewhere = record.comments.filter((c) => !view.scenarios[1].some((s) => shownRefs.has(s.id) && threadsAbout(record, s.id).includes(c)));
      if (elsewhere.length) {
        nav.push({ id: 'sp-comments', title: 'Other comments', n: elsewhere.length });
        sections.push(h('section.sp-sec', { id: 'sp-comments', data: { nav: 'sp-comments' } }, h('h2', 'Other comments', h('em', String(elsewhere.length))),
          elsewhere.map((c) => h('div', h('p.sp-on', `On ${subjectWords(record, c.on.kind, c.on.ref)}`), threadCard(ctx, c)))));
      }

      const moved = record.handoff && record.handoff.version !== view.specVersion;
      nav.push({ id: 'sp-version', title: 'Spec version' });
      sections.push(h('section.sp-sec.sp-version', { id: 'sp-version', data: { nav: 'sp-version' } },
        h('h2', 'Spec version'),
        h('p', h('code', view.specVersion)),
        h('p', moved
          ? `The slice was handed off as version ${record.handoff.version} and has changed since.`
          : `A fingerprint of what slice ${R.sliceNumber(record)} decided. It changes when a choice, a Given, When or Then, or a state changes. Hand-off records it.`)));

      const lock = record.handoff ? h('div.sp-lock', { attrs: { role: 'status' } },
        h('i.sp-lockmark'),
        h('div',
          h('b', released(record.handoff) ? (record.handoff.accepted ? 'Locked and accepted' : 'Locked and released') : 'Locked. Waiting for engineering'),
          h('span', handed ?? `Handed off by ${record.handoff.by} on ${dayOf(record.handoff.at)}, spec version ${record.handoff.version}.`))) : null;

      const link = (id, label) => h('button.sp-jump', { type: 'button', onclick: () => goTo(id, { flash: false }) }, label);
      const concept = Boolean(record.brief?.concept);
      const s = state.get();
      const prototype = s.feature?.files?.includes('out/prototype.html') && fileUrl(s, 'out/prototype.html');
      const previous = s.feature?.files?.includes('out/prototype.previous.html') && fileUrl(s, 'out/prototype.previous.html');
      const layoutCurrent = R.conceptLayoutCurrent(record, s.project?.settings);
      const current = layoutCurrent && s.feature?.prototypeRevision === view.specVersion;
      const nextMockAction = !R.conceptDecisionsCurrent(record) ? ['Redraw decisions from Brief', () => frame.go('brief')]
        : layoutCurrent ? ['Export the current prototype', doExport] : ['Update the layout', () => frame.go('layout')];
      const head = h('header.sp-head', { id: 'sp-top', data: { nav: 'sp-top' } },
        spec.lead.map((b) => (b.t === 'p' ? h('p.sp-footing', inline(b.text)) : block(b))),
        h('h1', spec.title ?? record.title),
        summary ? h('p.doc-l', inline(summary)) : null,
        h('p.sp-status', status ? h('span', inline(status)) : null, h('span.sp-v', 'Version ', h('code', view.specVersion)),
          h('span.sp-tpl', concept ? 'Product concept' : writtenAs(s.project?.settings?.playbook?.template))),
        prototype && current ? h('div.acts',
          h('a.btn.pri', { href: prototype, target: '_blank', rel: 'noopener' }, icon('play'), 'Try the prototype'),
          h('a.btn', { href: prototype, attrs: { download: 'prototype.html' } }, 'Download HTML'),
          previous ? h('a.btn.quiet', { href: previous, target: '_blank', rel: 'noopener' }, 'Previous prototype') : null) :
          concept && (prototype || previous || layoutCurrent || !R.conceptDecisionsCurrent(record)) ? h('div.banner.sp-nochoice',
            prototype || previous ? 'The saved prototype is from an earlier revision. ' : 'The current prototype needs an export. ',
            !layoutCurrent || s.me?.owner !== false ? h('button.lk', { type: 'button', onclick: nextMockAction[1] }, nextMockAction[0]) : null,
            prototype || previous ? [' ', h('a.lk', { href: prototype || previous, target: '_blank', rel: 'noopener' }, 'Open the previous mock')] : null) : null,
        lock,
        measure ? h('p.sp-measure', h('b', 'Works if'), h('span', measure.replace(/^Works if:\s*/, ''))) : null,
        intro.map(block),
        h('nav.sp-jumps', { attrs: { 'aria-label': 'Go to' } },
          jumps.scenarios ? link(jumps.scenarios, [h('b', String(building)), `${building === 1 ? 'scenario' : 'scenarios'}${concept ? '' : ' to build'}`]) : null,
          jumps.out ? link(jumps.out, [h('b', String(against)), 'not to build']) : null,
          jumps.confirm && confirm ? link(jumps.confirm, [h('b', String(confirm)), 'assumed, to confirm']) : null,
          verdictJump(view)),
        !anyChoice(view) ? h('div.banner.sp-nochoice', h('b', 'Nothing is chosen yet. '), 'The scenarios fill in as decisions are made. ', h('button.lk', { type: 'button', onclick: () => frame.go('decide') }, 'Go to Decide')) : null);

      return [head, ...sections];
    }

    /** "2 need you" after a build: to the first scenario that was missed or could not be checked. */
    function verdictJump(view) {
      const vs = verdictState(view.record);
      if (!vs.needs.length) return null;
      return h('button.sp-jump.sp-jump-warn', { type: 'button', onclick: () => goTo(`sp-sc-${slug(vs.needs[0].id)}`, { flash: true }) },
        h('b', String(vs.needs.length)), vs.needs.length === 1 ? 'scenario needs you' : 'scenarios need you');
    }

    function paintDoc() {
      const s = state.get();
      const view = s.view;
      if (!view) return;
      const record = view.record;
      text = null;
      failure = null;
      if (view.has.decisions) {
        try { text = renderSpec({ ...record, kitWork: s.feature?.componentKit ?? record.kitWork }, R.settingsForSlice(record, { ...s.project?.settings, layoutComponents: s.feature?.layoutComponents }), { screen: true }); } catch (error) { failure = error.message; }
      }
      const key = JSON.stringify([text, failure, kitLabel(s.feature?.componentKit), record.comments, record.handoff, view.specVersion, thumbCol()?.key, record.stage.layout, s.me?.seat, view.has.decisions,
        record.verdicts, record.verdictCalls, record.orders, (record.runs ?? []).length, record.updates, s.feature?.files?.length, s.feature?.prototypeRevision, s.job?.state === 'running' ? s.job.id : null]);
      if (key === docKey) return;
      const first = docKey === '';
      docKey = key;

      if (!view.has.decisions) {
        nav = [];
        clear(page, stateBlock({
          glyph: 'doc', title: 'Nothing to write up yet',
          text: 'The spec is written from your choices. It starts once the decisions are drawn.',
          acts: [h('button.btn.pri', { type: 'button', data: { primary: '' }, onclick: () => frame.go('decide') }, 'Go to Decide')],
        }));
        return;
      }
      if (failure) {
        nav = [];
        const has = s.feature.files.includes('out/spec.md');
        const template = aboutTemplate(failure);
        clear(page, stateBlock({
          glyph: 'doc', title: 'The spec could not be written',
          text: failure,
          acts: [h('a.btn.pri', { href: template ? playbookPath(frame.projectId) : `/p/${encodeURIComponent(frame.projectId)}/settings`, data: { primary: '' } }, template ? 'Open the Playbook' : 'Project settings'),
            has ? h('a.btn', { href: fileUrl(s, 'out/spec.md'), target: '_blank', rel: 'noopener' }, 'Open the last exported spec') : null].filter(Boolean),
        }));
        return;
      }

      const top = doc.scrollTop;
      const active = document.activeElement;
      const typing = page.contains(active) && active.dataset.k ? { k: active.dataset.k, at: active.selectionStart, end: active.selectionEnd } : null;
      page.classList.toggle('quiet', !first);
      clear(page, ...buildDoc(view));
      doc.style.scrollBehavior = 'auto';
      doc.scrollTop = top;
      doc.style.scrollBehavior = '';
      if (typing) {
        const back = page.querySelector(`[data-k="${CSS.escape(typing.k)}"]`);
        back?.focus({ preventScroll: true });
        if (back?.setSelectionRange && typing.at != null) back.setSelectionRange(typing.at, typing.end);
      }
      markPlaying(page.dataset.playing || null); // a redrawn document keeps the scenario that is playing outlined
      if (first) [...page.children].slice(0, 5).forEach((c, i) => enter(c, { i: i + 1, y: 14, blur: 7 }));
    }

    // ---------- left: in this document ----------
    let spyOn = null;
    function paintOutline() {
      const s = state.get();
      const cols = s.view?.record.stage.layout ? columns(s.view.record, s.project?.settings) : [];
      const key = JSON.stringify([nav, cols.map((c) => c.key), thumbCol()?.key]);
      if (key === outKey) return;
      outKey = key;
      if (!nav.length) {
        clear(list, h('p.pane-note', 'The outline fills in when there is a spec to read.'));
        foot.hidden = true;
        return;
      }
      clear(list, h('div.ot.sp-ot', nav.map((x) => h(`button.oti${x.sub ? '.sub' : ''}`, { type: 'button', data: { go: x.id }, onclick: () => { goTo(x.id, { flash: x.sub }); if (x.ref) pane.pick(x.ref); } },
        h('strong', x.num ? h('i.sp-on-n', String(x.num)) : null, h('span.ell', x.title), x.open ? h('i.sp-dot', { title: 'Open comment' }) : null, x.n ? h('em', String(x.n)) : null),
        x.note ? h('span', x.note) : null))));
      foot.hidden = cols.length < 2;
      if (cols.length > 1) {
        const col = thumbCol();
        const pick = picker('spec-wires', 'Show wireframes on', cols.map((c) => ({ id: c.key, name: c.name })), col.key,
          (key) => { shownOn.set(frame.featureId, key); paintDoc(); paintOutline(); paintSide(); });
        clear(foot, h('div.sp-pick', h('span', 'Wireframes shown on'), pick));
      }
      spyOn = null;
      spy();
    }

    function spy() {
      if (!nav.length) return;
      const edge = doc.getBoundingClientRect().top + 90;
      let current = 'sp-top';
      for (const x of nav) {
        const el = page.querySelector(`#${CSS.escape(x.id)}`);
        if (el && el.getBoundingClientRect().top <= edge) current = x.id;
      }
      if (doc.scrollTop > 40 && doc.scrollTop + doc.clientHeight >= doc.scrollHeight - 4) current = nav.at(-1).id;
      if (current === spyOn) return;
      spyOn = current;
      for (const b of list.querySelectorAll('[data-go]')) b.classList.toggle('on', b.dataset.go === current);
      list.querySelector(`[data-go="${CSS.escape(current)}"]`)?.scrollIntoView({ block: 'nearest' });
    }
    const currentScenario = () => nav.find((x) => x.id === spyOn)?.ref ?? null;
    let spying = 0;
    doc.addEventListener('scroll', () => { spying ||= requestAnimationFrame(() => { spying = 0; spy(); }); }, { passive: true });

    function paintSide() {
      const s = state.get();
      if (!s.view) return;
      side.paint({ state: s, view: s.view, text, exported: { ...exported } });
      pane.paint(s.view, s.project?.settings);
    }

    function paint() {
      paintDoc();
      paintOutline();
      paintSide();
      spy();
      checkExport();
      if (wanted && text) {
        const id = `sp-sc-${slug(wanted.scenario)}`;
        const change = wanted.change ? wanted.scenario : null;
        wanted = null;
        restore = '';
        setTimeout(() => { goTo(id, { smooth: false, flash: true }); if (change) sendBack(change); }, 30);
      } else if (restore && text) {
        const id = restore;
        restore = '';
        setTimeout(() => goTo(id, { smooth: false, mark: false }), 30);
      }
    }

    state.select((s) => [s.view, s.feature?.files, s.feature?.prototypeRevision, s.me, s.project?.settings, s.job], paint, { now: true });

    frame.onCleanup(keys('mod+Enter', () => {
      const s = state.get();
      if (!s.view) return;
      if (!s.view.has.decisions) { frame.go('decide'); return; }
      if (s.view.record.brief?.concept) { doExport(); return; }
      const act = nextAct(ctx, s.view, s.me?.seat ?? 'lead', { handOffNow, acceptNow }, s.project?.settings);
      if (act && !act.disabled) act.run();
    }));
    frame.onCleanup(keys('e', () => { if (state.get().view?.has.decisions) doExport(); }));
  },
};
