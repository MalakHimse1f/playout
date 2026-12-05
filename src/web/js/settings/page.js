// The settings page: every section of the project's two files and playout.json, each with help from an agent in place.
// This file only puts them together: navigation, the save bar, the guard against losing work, and who may change what.
//
//   mountSettings(root, { project, section }, { navigate }) → { unmount, update }

import { api } from '../api.js';
import { actions, getState, select } from '../state.js';
import { seatControl, skeleton, stateBlock, topBar } from '../chrome.js';
import { clear, dialog, enter, h, icon, keys, modKey, plural, reducedMotion, toast } from '../ui.js';
import { draftsFor, isDirty, unsaved } from './draft.js';
import { fileEditor, fileInfo } from './files.js';
import { aboutSection } from './about.js';
import { platformsSection } from './platforms.js';
import { allowanceSection } from './allowance.js';
import { playbookSection } from './playbook.js';
import { agentsSection } from './agents.js';
import { checksSection } from './checks.js';
import { kitsSection } from './kits.js';
import { setupBox } from './setup.js';
import { createKitByKindDialog } from './kit-review.js';
import { profileSection } from './profile.js';
import { historyViews } from './history.js';
import { featureRecords, readyChanges } from './records.js';
import { repaint } from './parts.js';
import { holdOn, markBlocking, showBlocking } from './blocking.js';

// What help from an agent offers in each section: lines that start the request, in the section's own terms.
const HELP = {
  about: { hints: ['Describe the app in two sentences for agents.', 'Say who uses it and why.'], placeholder: 'Rename the project to Habit Coach and describe it for agents.' },
  product: { hints: ['Our users are night-shift nurses.', 'The outcome is fewer missed doses.'], placeholder: 'Our users are nurses on night shifts. Success is fewer missed doses.' },
  platforms: { hints: ['We ship iPhone and Android, portrait only.', 'Add the web app at desktop width.'], placeholder: 'We ship iPhone and Android in portrait. Add the web at desktop width.' },
  team: { hints: ['Agents ask before adding a dependency.', 'Use our logger, never console.log.'], placeholder: 'Agents ask before adding a dependency, and every screen has an empty state.' },
  allowance: { hints: ['Our limit is one two-week sprint.', 'Count size in points.'], placeholder: 'Our limit is one two-week sprint.' },
  playbook: { hints: ['We write user stories, not Gherkin.', 'Nothing ships without a privacy sign-off.'], placeholder: 'We write user stories. Nothing ships without a privacy sign-off.' },
  agents: { hints: ['Use the cheapest model for research.', 'Review every build with Codex.'], placeholder: 'Use a cheaper model for research and review every build with Codex.' },
  checks: { hints: ['Run npm test after each build.', 'Lint with npm run lint.'], placeholder: 'Run npm test and npm run lint after each build.' },
  kits: { hints: ['New features use our Atlas kit.'], placeholder: 'New features use our Atlas kit.' },
};

const WARN = 'Needs a change before you can save';

const GROUPS = [
  { name: 'The product', items: [['about', 'About'], ['profile', 'Project profile'], ['product', 'What it is', 'PROJECT.md'], ['platforms', 'Where it ships']] },
  { name: 'How we work', items: [['team', 'Our rules', 'AGENTS.md'], ['allowance', 'Allowance'], ['playbook', 'Playbook']] },
  { name: 'How it runs', items: [['agents', 'Agents and models'], ['checks', 'Checks'], ['kits', 'Kits']] },
  { name: 'Project record', items: [['history', 'History']] },
];

export function mountSettings(root, { project: projectId, section }, { navigate }) {
  const cleanups = [];
  const home = `/p/${encodeURIComponent(projectId)}`;
  const isNew = new URLSearchParams(location.search).get('new') === '1';
  let built = null; // { drafts, sections, editors, setup } once the project is here
  let providers = null, providersError = null;
  let leaving = false;

  const nav = h('nav.st-nav', { attrs: { 'aria-label': 'Settings' } });
  const body = h('div.st-body');
  const inner = h('div.st-in', nav, body);
  const page = h('div.page.st.dots', inner);
  const bar = h('div.sx-bar');
  const dock = h('div.sx-dock');
  const foot = h('div.sx-foot', dock, bar);
  const top = topBar({ crumbs: [{ label: 'Projects', href: '/' }, { label: '…', href: home }, { label: 'Settings' }], right: [seatControl(cleanups)] });
  root.append(h('div.view.st-view', top, page, foot));

  const ctx = {
    project: () => getState().project,
    drafts: () => built.drafts,
    me: () => getState().me,
    readOnly: () => getState().me?.owner === false,
    href: (id, receipt) => `${home}/settings/${id}${receipt ? `?receipt=${encodeURIComponent(receipt)}` : ''}`,
    receipt: () => new URLSearchParams(location.search).get('receipt'),
    go(id, receipt) {
      history.replaceState(null, '', ctx.href(id, receipt));
      goTo(id);
    },
    /** Asks for a team kit, or for a new revision of `id`: a dialog of its own, with the agent switcher. */
    askKit(id, kind = 'components') {
      createKitByKindDialog(ctx, { kind, previous: id ?? null, onDone: (nextKind, kitId) => ctx.showKit(kitId, nextKind) });
    },
    showKit(id, kind = 'components') {
      const kits = built.sections.find((s) => s.id === 'kits');
      kits.show(id, kind);
      ctx.go('kits');
    },
    kits: () => getState().kits,
    providers: () => providers ?? getState().providers,
    providersError: () => providersError,
    async loadProviders() {
      providersError = null;
      try { providers = await api.providers(); } catch (error) { providersError = error.message; }
      syncAll();
    },
    width: () => body.clientWidth || 900,
    changed: () => paintChrome(),
    /** Takes the person to an item in another section that holds them up, marked until `fixed()`. */
    point(id, key, fixed) {
      const el = document.querySelector(`.st-view [data-block="${CSS.escape(key)}"]`);
      if (!el) return id ? ctx.go(id) : null;
      if (id) history.replaceState(null, '', ctx.href(id));
      reach(id, el);
      if (fixed) holdOn(el, fixed);
    },
  };

  actions.closeFeature();
  actions.openProject(projectId);

  // ---------- building ----------

  function paint() {
    const { project, errors } = getState();
    if (project?.id !== projectId) {
      if (built) return;
      clear(nav);
      return clear(body, errors.project
        ? stateBlock({ glyph: 'folder', title: 'Settings could not be opened', text: errors.project, acts: [h('button.btn.pri', { type: 'button', onclick: () => actions.openProject(projectId) }, 'Try again'), h('a.btn', { href: '/' }, 'All projects')] })
        : skeleton(6));
    }
    const link = top.querySelectorAll('.crumb a')[1];
    if (link) { link.textContent = project.name; link.title = project.name; }
    document.title = `Settings · ${project.name} · Playout`;
    // Reading the drafts again moves pending changes onto what was just read.
    const drafts = draftsFor(project);
    if (!built) build(drafts);
    syncAll();
  }

  function build(drafts) {
    built = { drafts, sections: [], editors: {}, setup: null };
    const product = fileEditor(ctx, 'PROJECT.md');
    const team = fileEditor(ctx, 'AGENTS.md');
    built.editors = { product, team };
    built.sections = [aboutSection(ctx), profileSection(ctx), product, platformsSection(ctx), team, allowanceSection(ctx), playbookSection(ctx), agentsSection(ctx), checksSection(ctx), kitsSection(ctx)];
    built.setup = setupBox(ctx, { onClose: () => showGeneral(false) });
    built.help = new Map(); // section id → its help box, made the first time it is opened
    built.history = historyViews(ctx);
    built.banner = h('div');
    built.describe = h('button.btn.st-describe', { type: 'button', data: { k: 'st-describe' }, onclick: () => showGeneral(built.setup.el.hidden, true) }, icon('agent'), 'Describe how your team works');
    built.head = h('header.st-h', h('div', h('h1', 'Settings'), h('p', 'What every agent reads before it works on this project. Change it by hand, or ask an agent for help in any section. It is all saved as files in the project.')), built.describe);
    built.setup.el.hidden = !built.setup.busy() && section !== 'setup';
    for (const s of built.sections) if (s.footer) s.el.append(s.footer());
    for (const s of built.sections) addHelp(s);
    clear(body, built.head, built.banner, built.setup.el, built.sections.map((s) => s.el), built.history.journal, built.history.chart);
    [built.head, built.setup.el, ...built.sections.slice(0, 3).map((s) => s.el)].forEach((el, i) => enter(el, { i, y: 14 }));

    cleanups.push(drafts.settings.on(() => syncAll()));
    cleanups.push(product.destroy, team.destroy, () => built.setup.destroy(), () => { for (const box of built.help.values()) box.destroy(); }, built.history.destroy, built.sections.find((s) => s.id === 'kits').destroy);
    paintNav();
    requestAnimationFrame(() => {
      for (const e of Object.values(built.editors)) e.resize();
      if (isNew && !ctx.readOnly()) {
        goTo(section ?? 'product', false);
        if (!section || section === 'product') product.focus();
      } else if (section) goTo(section, false);
      if (section === 'kits') {
        const params = new URLSearchParams(location.search);
        const kind = params.get('kind');
        if (params.has('kit') && ['components', 'devices', 'surfaces', 'presets'].includes(kind)) {
          built.sections.find((s) => s.id === 'kits').show(params.get('kit'), kind);
        }
      }
      spy();
    });
  }

  /** The box for describing the whole team: shown from the page head, and while its run or proposal is open. */
  function showGeneral(on, focus = false) {
    const box = built.setup.el;
    if (on === !box.hidden) { if (on && focus) built.setup.focus(); return; }
    box.hidden = !on;
    built.describe.setAttribute('aria-expanded', String(on));
    if (on) { enter(box, { y: 10 }); if (focus) built.setup.focus(); }
  }

  /** A help button in the section's head, and the help box it opens under the head, in place. */
  function addHelp(s) {
    const head = s.el.querySelector(':scope > .st-sec-h');
    if (!head || !HELP[s.id]) return;
    const title = s.el.getAttribute('aria-label') ?? s.id;
    const host = h('div.st-help-box');
    host.hidden = true;
    const toggle = (open) => {
      let box = built.help.get(s.id);
      if (open && !box) {
        box = setupBox(ctx, { focus: title, ...HELP[s.id], onClose: () => toggle(false) });
        built.help.set(s.id, box);
        host.append(box.el);
      }
      host.hidden = !open;
      button.setAttribute('aria-expanded', String(open));
      button.classList.toggle('on', open);
      if (open) { enter(box.el, { y: 8 }); box.sync(); box.focus(); } else button.focus({ preventScroll: true });
    };
    const button = h('button.st-help', { type: 'button', data: { k: `help-${s.id}` }, attrs: { 'aria-expanded': 'false', 'aria-label': `Ask for help with ${title}` }, onclick: () => toggle(host.hidden) }, icon('agent'), h('span', 'Ask for help'));
    head.classList.add('has-help');
    head.append(button);
    head.after(host);
  }

  function syncAll() {
    if (!built || getState().project?.id !== projectId) return;
    const ro = ctx.readOnly();
    for (const s of built.sections) {
      // Kits only reads: its catalog stays usable for everyone.
      if (s.body && !['kits', 'profile'].includes(s.id)) s.body.disabled = ro;
      s.sync();
    }
    for (const b of body.querySelectorAll('.st-help, .st-describe')) b.hidden = ro;
    if (ro) { built.setup.el.hidden = true; for (const el of body.querySelectorAll('.st-help-box')) el.hidden = true; }
    for (const box of built.help.values()) box.sync();
    built.setup.sync();
    built.history.sync();
    paintBanner();
    paintChrome();
  }

  function paintBanner() {
    const me = ctx.me();
    repaint(built.banner, me?.owner === false
      ? h('div.sx-banner.card.soft', icon('seat'), h('p', h('b', 'You are reading, through a shared link. '), 'These settings live on the owner’s machine and only the owner can change them. You can read every file and rule, and ask for a change.'))
      : null);
  }

  // ---------- navigation ----------

  let spied = section ?? 'about';

  function paintNav() {
    if (!built) return;
    const d = built.drafts;
    const pending = new Set(d.settings.changes({ kits: ctx.kits(), providers: ctx.providers() }).map((c) => c.sec));
    if (d.files['PROJECT.md'].dirty()) pending.add('product');
    if (d.files['AGENTS.md'].dirty()) pending.add('team');
    const blocked = new Set(blockers().map((p) => p.sec));
    const project = ctx.project();
    const sectionLink = ([id, name, file], horizontal = false) => h(`a.oti${spied === id ? '.on' : ''}`, {
      href: `${home}/settings/${id}`, data: { sec: id, k: `${horizontal ? 'tab' : 'nav'}-${id}` }, onclick: (e) => pick(e, id),
      attrs: { 'aria-current': spied === id ? 'true' : null },
    }, h('strong', name,
      // The phone row folds into a picker, which reads a section's state from its .mk (segmented.js).
      blocked.has(id) ? (horizontal ? h('i.mk', { data: { s: 'needs you' }, title: WARN })
        : h('i.st-warn', { title: WARN, attrs: { 'aria-label': WARN } }))
        : pending.has(id) ? h('i.st-dot', { title: 'Unsaved changes' }) : null,
      !horizontal && file ? h('em', file) : null));
    repaint(nav,
      h('a.st-back', { href: home, data: { k: 'st-back' }, attrs: { 'aria-label': `Back to ${project.name}` } }, icon('back'), h('span', project.name)),
      GROUPS.map((g) => h('div.st-grp', h('h3', g.name), h('div.ot', g.items.map((item) => sectionLink(item))))),
      h('div.seg.st-tabs', { data: { flag: 'needs you', flagSay: 'Another section needs a change before you can save' }, attrs: { 'aria-label': 'Settings section', role: 'group' } }, GROUPS.flatMap((g) => g.items.map((item) => sectionLink(item, true)))));
  }

  function pick(e, id) {
    if (e.metaKey || e.ctrlKey || e.shiftKey) return;
    e.preventDefault();
    const query = new URLSearchParams(location.search);
    query.delete('receipt');
    history.replaceState(null, '', `${home}/settings/${id}${query.size ? '?' + query : ''}`);
    goTo(id);
  }

  /** Goes to `el`, an item in section `id` that holds up a save. */
  function reach(id, el) {
    if (id) {
      body.classList.remove('st-reading');
      built.history.show(id, null);
      spied = id;
    }
    clearTimeout(jumping);
    jumping = setTimeout(() => { jumping = 0; }, 900);
    showBlocking(el);
    mark();
  }

  /** Goes to what holds up the save: the item itself when it is on the page, else its section. */
  function goToProblem(p) {
    const el = p && body.querySelector(`[data-block="${CSS.escape(p.field)}"]`);
    if (el) reach(p.sec, el); else if (p) goTo(p.sec);
  }

  /** What holds up saving playout.json now: only while it has unsaved changes and the person may save. */
  function blockers() {
    const d = built?.drafts.settings;
    if (!d || ctx.readOnly() || !d.dirty()) return [];
    return d.problems({ kits: ctx.kits() });
  }

  let jumping = 0;
  function goTo(id, smooth = true) {
    if (!built) return;
    const reading = ['history', 'allowance-history'].includes(id);
    body.classList.toggle('st-reading', reading);
    built.history.show(id, ctx.receipt());
    const target = body.querySelector(`#st-${CSS.escape(id)}`);
    if (!target) return;
    spied = id === 'allowance-history' ? 'allowance' : id;
    clearTimeout(jumping);
    jumping = setTimeout(() => { jumping = 0; }, 700);
    const y = target.getBoundingClientRect().top - page.getBoundingClientRect().top + page.scrollTop - (page.clientWidth < 900 ? 64 : 18);
    page.scrollTo({ top: reading || id === 'about' ? 0 : y, behavior: smooth && !reading && !reducedMotion() ? 'smooth' : 'auto' });
    mark();
  }

  function mark() {
    for (const a of nav.querySelectorAll('[data-sec]')) {
      const on = a.dataset.sec === spied;
      a.classList.toggle('on', on);
      if (on) a.setAttribute('aria-current', 'true');
      else a.removeAttribute('aria-current');
    }
  }

  function spy() {
    if (!built || jumping || body.classList.contains('st-reading')) return;
    const line = page.getBoundingClientRect().top + 170;
    const atEnd = page.scrollTop + page.clientHeight >= page.scrollHeight - 4;
    const next = atEnd ? 'kits' : built.sections.filter((s) => s.el.getBoundingClientRect().top < line).at(-1)?.id ?? 'about';
    if (next !== spied) { spied = next; mark(); }
  }
  page.addEventListener('scroll', spy, { passive: true });

  // ---------- the save bar ----------

  let reviewing = false;
  let lastBar = '';

  const context = () => ({ kits: ctx.kits(), providers: ctx.providers() });

  let fade = 0;
  async function saveSettings() {
    if (ctx.readOnly()) return false;
    reviewing = false;
    const d = built.drafts.settings;
    const ok = await d.save(context());
    // The "saved" card leaves by itself, unless the person is reading what changed.
    const at = d.saved?.at;
    clearTimeout(fade);
    if (ok && at) fade = setTimeout(() => { if (d.saved?.at === at && !reviewing && !bar.matches(':hover, :focus-within')) d.dismiss(); }, 12000);
    return ok;
  }

  const changeList = (list, undo) => h('ul.sx-changes', list.map((c) => h('li',
    h('b', c.label),
    h('span.sx-was', h('s', c.before), icon('arrow'), h('span', c.after)),
    undo ? h('button.pb-x', { type: 'button', data: { k: `undo-${c.key}` }, attrs: { 'aria-label': `Undo the change to ${c.label}` }, title: 'Undo this change', onclick: () => undo(c) }, icon('x')) : h('span'))));

  /** What the new rules would do to features already under way, by the ready check. */
  function effects() {
    const d = built.drafts.settings;
    const records = featureRecords(ctx.project(), () => paintBar(true));
    const list = readyChanges(records, d.base, d.now).slice(0, 4);
    if (!list.length) return null;
    return h('div.sx-effects', h('b', 'On features under way'), h('ul', list.map((e) => h('li', h('i.tag', e.pass ? 'now passes' : 'now fails'), h('span', `${e.title}: ${e.label}${e.pass || !e.detail ? '' : `. ${[e.detail].flat().join(' ')}`}`)))));
  }

  function paintBar(force = false) {
    const d = built.drafts.settings;
    const list = d.changes(context());
    const shown = list.filter((c) => !c.minor);
    const problems = d.problems({ kits: ctx.kits() });
    const key = JSON.stringify([shown, problems, d.error, d.saving, d.saved?.at, reviewing, ctx.readOnly()]);
    if (key === lastBar && !force) return;
    const was = bar.firstElementChild?.dataset.kind;
    lastBar = key;
    let card = null;
    if (!ctx.readOnly() && list.length) {
      card = h('div.sx-card', { data: { kind: 'dirty', block: 'save-bar' }, attrs: { role: 'region', 'aria-label': 'Unsaved settings' } },
        reviewing ? h('div.sx-card-b', changeList(shown, (c) => d.revert(c.path)), effects(),
          h('label.hs-basis', 'Save note (optional)', h('input.in', { value: d.note, attrs: { 'aria-label': 'Save note' }, oninput: (e) => { d.note = e.target.value; } }))) : null,
        problems.length ? h('div.sx-blocks', { attrs: { role: 'alert' } },
          h('b', problems.length === 1 ? 'One thing to change before you can save' : `${problems.length} things to change before you can save`),
          h('ul', problems.map((p, i) => h('li', h('span', p.text),
            h('button.lk', { type: 'button', data: { k: i ? `bar-go-${i}` : 'bar-go' }, onclick: () => goToProblem(p) }, 'Show me')))))
          : d.error ? h('p.sx-err', { attrs: { role: 'alert' } }, h('b', 'Not saved. '), d.error) : null,
        h('div.sx-card-f',
          h('button.sx-count', { type: 'button', data: { k: 'bar-review' }, attrs: { 'aria-expanded': String(reviewing) }, onclick: () => { reviewing = !reviewing; paintBar(); } },
            h('i.num', String(shown.length)), h('span', h('b', `${shown.length === 1 ? 'Unsaved change' : 'Unsaved changes'}`), h('small', reviewing ? 'playout.json · hide' : 'playout.json · review'))),
          h('span.fe-sp'),
          h('button.btn.sm.quiet', { type: 'button', data: { k: 'bar-discard' }, onclick: () => { reviewing = false; d.discard(); } }, 'Discard'),
          // Held, not dead, while something blocks it: pressing it goes to the first thing to change.
          h(`button.btn.sm.pri${d.saving ? '.busy' : ''}${problems.length ? '.held' : ''}`, {
            type: 'button', data: { k: 'bar-save' }, disabled: d.saving,
            attrs: { 'aria-disabled': problems.length ? 'true' : null, title: problems.length ? 'Change what is marked first' : null },
            onclick: () => (problems.length ? goToProblem(problems[0]) : saveSettings()),
          }, 'Save', h('kbd', `${modKey()} S`))));
    } else if (!ctx.readOnly() && d.saved) {
      const done = d.saved.changes.filter((c) => !c.minor);
      card = h('div.sx-card.ok', { data: { kind: 'saved' }, attrs: { role: 'status' } },
        reviewing ? h('div.sx-card-b', changeList(done)) : null,
        h('div.sx-card-f',
          h('span.sx-ok', icon('ok')),
          h('button.sx-count', { type: 'button', data: { k: 'bar-what' }, attrs: { 'aria-expanded': String(reviewing) }, onclick: () => { reviewing = !reviewing; paintBar(); } },
            h('span', h('b', 'Saved to playout.json'), h('small', `${plural(done.length, 'change')} · ${reviewing ? 'hide' : 'what changed'}`))),
          h('span.fe-sp'),
          d.saved.receipt ? h('a.lk', { href: ctx.href('history', d.saved.receipt) }, 'View receipt') : null,
          h('button.btn.sm.quiet', { type: 'button', data: { k: 'bar-undo' }, onclick: async () => { if (await d.undoSave(context())) toast('Put back and saved.', { quiet: true }); } }, 'Undo'),
          h('button.btn.sm', { type: 'button', data: { k: 'bar-ok' }, onclick: () => { reviewing = false; d.dismiss(); } }, 'Done')));
    } else if (!ctx.readOnly() && d.error) {
      card = h('div.sx-card', { data: { kind: 'error' } }, h('p.sx-err', { attrs: { role: 'alert' } }, h('b', 'Not saved. '), d.error), h('div.sx-card-f', h('span.fe-sp'), h('button.btn.sm', { type: 'button', onclick: () => d.dismiss() }, 'Dismiss')));
    } else reviewing = false;
    repaint(bar, card);
    if (card && card.dataset.kind !== was) enter(card, { y: 24, name: 'spring' });
  }

  // ---------- a new project: from here to the first brief ----------

  let lastDock = '';
  function paintDock() {
    if (!isNew || ctx.readOnly()) return;
    const d = built.drafts;
    const written = (name) => !fileInfo(name).placeholder.test(d.files[name].text) && Boolean(d.files[name].text.trim());
    const steps = [['product', 'What it is', 'PROJECT.md'], ['team', 'How you work', 'AGENTS.md']];
    const key = JSON.stringify([written('PROJECT.md'), written('AGENTS.md'), leaving]);
    if (key === lastDock) return;
    lastDock = key;
    const first = !dock.firstElementChild;
    repaint(dock, h('div.sx-card.sx-new',
      h('ol', steps.map(([id, name, file], i) => h(`li${written(file) ? '.done' : ''}`, h('button', { type: 'button', data: { k: `new-${id}` }, onclick: () => { goTo(id); built.editors[id].focus(); } },
        h('i.num', written(file) ? icon('ok') : String(i + 1)), h('span', h('b', name), h('small', file)))))),
      h(`button.btn.pri${leaving ? '.busy' : ''}`, { type: 'button', data: { k: 'new-brief' }, onclick: firstBrief }, 'Write the first brief', icon('arrow'))));
    if (first) enter(dock.firstElementChild, { y: 30, name: 'spring', delay: 300 });
  }

  async function firstBrief() {
    leaving = true;
    paintDock();
    const failed = await saveAll();
    leaving = false;
    if (failed.length) { paintDock(); toast(failed[0], { quiet: true, ms: 5000 }); goToProblem(blockers()[0]); return; }
    navigate(`${home}?brief`);
  }

  function paintChrome() {
    if (!built || getState().project?.id !== projectId) return;
    paintBar();
    markBlocking(body, blockers().map((p) => p.field), (key) => !key.startsWith('playbook.')); // the Playbook marks its own
    paintNav();
    paintDock();
    built.setup.sync();
  }

  // ---------- saving everything, and not losing it ----------

  /** Saves whatever is unsaved. Resolves to the sentences of what would not save. */
  async function saveAll() {
    const d = built.drafts;
    const failed = [];
    for (const f of Object.values(d.files)) if (f.dirty() && !(await f.save())) failed.push(`${f.name}: ${f.error ?? 'not saved'}`);
    if (d.settings.dirty() && !(await saveSettings())) failed.push(`playout.json: ${d.settings.error ?? 'not saved'}`);
    return failed;
  }

  const discardAll = () => {
    built.drafts.settings.discard();
    for (const f of Object.values(built.drafts.files)) f.discard();
  };

  function guard(e) {
    if (!built || ctx.readOnly() || e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    const a = e.target.closest?.('a[href]');
    if (!a || a.target || a.hasAttribute('download') || !isDirty(built.drafts)) return;
    const url = new URL(a.href, location.href);
    if (url.origin !== location.origin || url.pathname.startsWith(`${home}/settings`) || /^\/(api|core|kits|files|web)\//.test(url.pathname)) return;
    e.preventDefault();
    const to = url.pathname + url.search;
    const names = unsaved(built.drafts);
    const pending = built.drafts.settings.changes(context()).filter((c) => !c.minor);
    dialog({
      title: 'Leave without saving?',
      sub: `Unsaved changes in ${names.join(' and ')}.`,
      body: h('ul.sx-leave', names.map((name) => h('li', h('b', name), h('span', name === 'playout.json' ? pending.map((c) => c.label).join(', ') : 'Your text differs from the file on disk.')))),
      actions: [
        { label: 'Stay', on: (d) => d.close() },
        { label: 'Discard and leave', on: (d) => { discardAll(); d.close(); navigate(to); } },
        { label: 'Save and leave', primary: true, on: async (d) => { const failed = await saveAll(); if (failed.length) throw new Error(failed[0]); d.close(); navigate(to); } },
      ],
    });
  }
  document.addEventListener('click', guard, true);
  cleanups.push(() => document.removeEventListener('click', guard, true));

  cleanups.push(keys('mod+s', () => {
    if (!built || ctx.readOnly()) return toast('Only the owner can change settings.', { quiet: true });
    const editor = Object.values(built.editors).find((e) => e.holds(document.activeElement));
    if (editor && built.drafts.files[editor.id === 'product' ? 'PROJECT.md' : 'AGENTS.md'].dirty()) return editor.save();
    if (isDirty(built.drafts)) return saveAll().then(() => { if (blockers().length) goToProblem(blockers()[0]); });
    toast('Nothing to save.', { quiet: true, ms: 1600 });
  }, { inFields: true }));

  // Files change under a person's editor or another tab: look again when they come back.
  const look = () => { if (document.visibilityState === 'visible') actions.openProject(projectId, { quiet: true }); };
  addEventListener('focus', look);
  document.addEventListener('visibilitychange', look);
  let sizing = 0;
  const resize = () => { clearTimeout(sizing); sizing = setTimeout(() => { if (built) for (const e of Object.values(built.editors)) e.resize(); }, 120); };
  addEventListener('resize', resize);
  cleanups.push(() => { removeEventListener('focus', look); document.removeEventListener('visibilitychange', look); removeEventListener('resize', resize); });

  // Subscribing paints at once when the project is already loaded, so it comes after everything paint reads.
  cleanups.push(select((s) => [s.project, s.errors.project, s.kits, s.providers, s.me], paint));

  return {
    update(params) {
      if (params.section) goTo(params.section);
    },
    unmount() {
      if (built && isDirty(built.drafts)) {
        const names = unsaved(built.drafts).join(' and ');
        toast(`Your unsaved changes to ${names} are kept while this tab is open.`, { quiet: true, action: { label: 'Go back', on: () => navigate(`${home}/settings`) } });
      }
      for (const fn of cleanups) fn();
    },
  };
}
