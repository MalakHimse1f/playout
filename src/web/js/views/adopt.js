// Adopt existing folders (PL-056): the proposal Playout made from the folders' planning material, asked in order.
// Settings and structure, one answer per change; then, on its own, whether to import items; the import preview with
// what is excluded and why; a summary; then the changes, a recovery commit on its own consent, and Undo.
// Desktop and phone open the same page on the same proposal: every answer is saved on the Mac by revision, and each
// screen repaints when the other answers. At phone width each file or item opens in a drawer and sections collapse.

import { STATE_WORDS, recoveryCommitNote, undoneCommits, undoneKept } from '/core/adopt.js';
import { proposalRows, summaryWords } from '../adopt-rows.js';
import { events, request } from '../api.js';
import { seatControl, skeleton, stateBlock, topBar } from '../chrome.js';
import { disclosure } from '../controls.js';
import { clear, dialog, h, icon, plural, relTime, shortDir, toast } from '../ui.js';

const KIND = { create: 'Created', move: 'Moved', rewrite: 'Rewritten', kept: 'Left alone' };
const ANSWERS = [['accept', 'Accept'], ['decline', 'Decline'], ['postpone', 'Postpone']];
const REASON = { 'in-progress': 'In progress', finished: 'Finished', decision: 'Waits on a decision', unclear: 'Unclear status', already: 'Already in the backlog', declined: 'Declined', 'not-asked': 'Not imported', blocked: 'Not imported' };

export function mountAdopt(root, { id }, { navigate }) {
  const cleanups = [];
  const body = h('div.page-in.ad');
  const scrim = h('div.scrim.ad-scrim', { onclick: () => closeDrawer() });
  const drawer = h('aside.drawer.ad-drawer', { attrs: { 'aria-label': 'Details', 'aria-modal': 'true', role: 'dialog' } });
  const view = h('div.view', topBar({ crumbs: [{ label: 'Projects', href: '/' }, { label: 'Adopt folders' }], right: [seatControl(cleanups)] }), h('div.page.dots', body), scrim, drawer);
  root.append(view);
  document.title = 'Adopt folders · Playout';

  let data = null;
  let painted = false;
  const open = new Map(); // which sections are open, kept across repaints
  let notNow = false; // the recovery commit, put off on this screen only

  async function load() {
    try {
      data = await request('GET', `/api/adoptions/${encodeURIComponent(id)}`);
      document.title = `Adopt ${data.name} · Playout`;
      paint();
    } catch (error) {
      clear(body, stateBlock({ glyph: 'folder', title: 'This proposal could not be opened', text: error.message, acts: [h('a.btn', { href: '/' }, 'All projects')] }));
    }
  }
  clear(body, skeleton(6));
  load();
  cleanups.push(events({}, { adoption: (e) => { if (e.id === id && e.rev !== data?.rev) load(); } }));
  const onKey = (e) => { if (e.key === 'Escape' && drawer.classList.contains('on')) closeDrawer(); };
  addEventListener('keydown', onKey);
  cleanups.push(() => removeEventListener('keydown', onKey));

  /** One write on the Mac. A screen that answered from an older version gets the latest, and is told so. */
  async function send(what, payload, button) {
    button?.classList.add('busy');
    try {
      data = await request('POST', `/api/adoptions/${encodeURIComponent(id)}/${what}`, { base: data.rev, ...payload });
      paint();
      return data;
    } catch (error) {
      if (error.status === 409 && error.body?.reason === 'stale') { await load(); toast('This changed on another screen. You see the latest now.', { quiet: true }); }
      else toast(error.message, { quiet: true, ms: 7000 });
      return null;
    } finally {
      button?.classList.remove('busy');
    }
  }

  // ---------- the drawer: one file or item, its preview or diff ----------

  function openDrawer(title, sub, content, foot) {
    clear(drawer,
      h('div.dr-h', h('div', h('h2', title), sub ? h('p', sub) : null), h('button.icon-btn', { type: 'button', attrs: { 'aria-label': 'Close' }, onclick: closeDrawer }, icon('x'))),
      h('div.dr-b.ad-dr-b', content),
      foot ? h('div.ad-dr-f', foot) : null);
    drawer.classList.add('on');
    scrim.classList.add('on');
    drawer.querySelector('.icon-btn')?.focus({ preventScroll: true });
  }
  function closeDrawer() { drawer.classList.remove('on'); scrim.classList.remove('on'); }

  const pre = (text) => h('pre.ad-pre', text);
  const diffView = (lines) => h('div.ad-diff', { attrs: { role: 'table', 'aria-label': 'Changes, line by line' } }, lines.map((l) => h(`div.ad-dl${l.op === '+' ? '.add' : l.op === '-' ? '.del' : ''}`, { attrs: { role: 'row' } }, h('span', { attrs: { 'aria-label': l.op === '+' ? 'added' : l.op === '-' ? 'removed' : 'kept' } }, l.op), h('code', l.text || ' '))));

  function showChange(c) {
    const where = `${c.label}: ${c.rel}`;
    if (c.kind === 'rewrite') return openDrawer(c.rel, `${KIND.rewrite} in ${c.label}`, [h('p.ad-note', c.why), diffView(c.diff ?? [])], answerSeg(c));
    if (c.kind === 'move') return openDrawer(c.rel, `${KIND.move} to ${c.to}, in ${c.label}`, [h('p.ad-note', c.why), h('p.ad-k', 'The file as it is, unchanged after the move'), pre(c.text)], answerSeg(c));
    return openDrawer(c.rel, `${KIND.create} in ${c.label}`, [
      h('p.ad-note', c.why),
      c.files?.length > 1 ? h('p.ad-k', `Files: ${c.files.join(', ')}`) : null,
      c.text ? pre(c.text) : null,
    ], c.import ? null : answerSeg(c, where));
  }
  /** One file of the proposal: its content, or its diff for a rewrite. Files made together share one answer. */
  function showRow(r) {
    const c = r.change;
    const sub = r.kind === 'move' ? `${KIND.move} to ${r.to}, in ${c.label}` : `${KIND[r.kind]} in ${c.label}`;
    const content = r.kind === 'rewrite' ? diffView(r.diff ?? []) : typeof r.text === 'string' ? pre(r.text) : null;
    openDrawer(r.rel, sub, [
      h('p.ad-note', r.why),
      r.together > 1 && r.kind !== 'kept' ? h('p.ad-k', `Made together with the other ${plural(r.together - 1, 'file')} of this change: one answer for all ${r.together}.`) : null,
      r.kind === 'move' ? h('p.ad-k', 'The file as it is, unchanged after the move') : null,
      content,
    ], r.kind === 'kept' || c.import ? null : answerSeg(c, `${c.label}: ${r.rel}`));
  }
  async function showLeft(f) {
    openDrawer(f.rel, `Left alone in ${f.label}`, [h('p.ad-note', f.why), h('p.ad-k', 'Your file stays as it is. Playout only read it.')]);
    try {
      const file = await request('GET', `/api/adoptions/${encodeURIComponent(id)}/file?label=${encodeURIComponent(f.label)}&rel=${encodeURIComponent(f.rel)}`);
      if (drawer.classList.contains('on') && drawer.querySelector('h2')?.textContent === f.rel) drawer.querySelector('.ad-dr-b')?.append(typeof file.text === 'string' ? pre(file.text) : h('p.ad-k', 'It is not text Playout can show.'));
    } catch (error) {
      drawer.querySelector('.ad-dr-b')?.append(h('p.ad-k', error.message));
    }
  }
  function showItem(o, offered) {
    const box = offered ? h(`button.ck-r${o.selected ? '.on' : ''}`, { type: 'button', attrs: { 'aria-pressed': String(o.selected) }, onclick: (e) => toggle(o, e.currentTarget).then(() => { const now = data.offered.find((x) => x.key === o.key); if (now) showItem(now, true); }) },
      h('i.box'), h('span', o.selected ? 'Import as Queued' : 'Not selected, stays where it is')) : null;
    openDrawer(o.title, offered ? STATE_WORDS.unstarted : (REASON[o.reason] ?? o.reason), [
      offered ? null : h('p.ad-note', o.why),
      h('p.ad-k', o.sources.length > 1 ? `Sources, shown once (${o.sources.length})` : 'Source'),
      h('ul.ad-src', o.sources.map((s) => h('li', h('code', s.to ?? s.rel), `${s.to ? ` (moved there from ${s.rel})` : ''} line ${s.line}, in ${s.label}`))),
      o.detail ? [h('p.ad-k', 'Words with it'), h('p.ad-note', o.detail)] : null,
      offered ? h('p.ad-k', 'Copied into the new backlog as unstarted, with no decisions or layouts yet. The source stays as it is.') : null,
    ], box);
  }

  // ---------- parts ----------

  function answerSeg(c, label = `${c.label}: ${c.rel}`) {
    return h('div.seg.ad-seg', { attrs: { role: 'radiogroup', 'aria-label': `Answer for ${label}` } }, ANSWERS.map(([value, words]) => h(`button${c.decision === value ? '.on' : ''}`, {
      type: 'button', attrs: { role: 'radio', 'aria-checked': String(c.decision === value) },
      onclick: (e) => send('decide', { choices: { [c.id]: c.decision === value ? null : value } }, e.currentTarget).then((v) => {
        if (!v || !drawer.classList.contains('on')) return;
        // The open drawer shows the same file again, with its new answer.
        const shown = drawer.querySelector('h2')?.textContent;
        const row = proposalRows(v.changes).find((r) => r.change.id === c.id && r.rel === shown);
        if (row) showRow(row);
      }),
    }, words)));
  }

  const section = (key, summary, content, { start = true } = {}) => {
    const d = disclosure({ key: `ad-${key}`, summary, body: content, open: open.has(key) ? open.get(key) : start, onToggle: (on) => open.set(key, on), cls: 'ad-sec' });
    return d;
  };

  function changeRow(c, i) {
    return h(`div.ad-row${painted ? '' : '.rise'}`, { style: { '--i': Math.min(i, 12) }, data: { k: `ad-${c.id}` } },
      h('button.ad-open', { type: 'button', onclick: () => showChange(c), attrs: { 'aria-label': `${c.kind === 'rewrite' || c.kind === 'move' ? 'Diff' : 'Preview'} of ${c.rel}` } },
        h('span.ad-path', h('code', c.rel), c.to ? h('span.ad-to', ` to ${c.to}`) : null),
        h('span.ad-why', c.why)),
      h('span.ad-tags', h(`i.tag${c.kind === 'create' ? '' : '.ink'}`, KIND[c.kind]), h('span.ad-lbl', c.label)),
      h('div.ad-acts', h('button.btn.sm.quiet.ad-pv', { type: 'button', onclick: () => showChange(c) }, c.kind === 'create' ? 'Preview' : 'Diff'), answerSeg(c)));
  }

  function fileRow(r, i) {
    const c = r.change;
    return h(`div.ad-row${painted ? '' : '.rise'}`, { style: { '--i': Math.min(i, 12) }, data: { k: `ad-${c.id}-${r.rel}` } },
      h('button.ad-open', { type: 'button', onclick: () => showRow(r), attrs: { 'aria-label': `${r.kind === 'rewrite' ? 'Diff' : 'Preview'} of ${r.rel}` } },
        h('span.ad-path', h('code', r.rel), r.to ? h('span.ad-to', ` to ${r.to}`) : null),
        h('span.ad-why', r.why)),
      h('span.ad-tags', h(`i.tag${r.kind === 'move' || r.kind === 'rewrite' ? '.ink' : ''}`, KIND[r.kind]), h('span.ad-lbl', c.label)),
      h('div.ad-acts', h('button.btn.sm.quiet.ad-pv', { type: 'button', onclick: () => showRow(r) }, r.kind === 'rewrite' ? 'Diff' : 'Preview'), r.kind === 'kept' ? null : answerSeg(c, `${c.label}: ${r.rel}`)));
  }

  function leftRow(f) {
    return h('button.ad-row.ad-left', { type: 'button', onclick: () => showLeft(f) },
      h('span.ad-open', h('span.ad-path', h('code', f.rel)), h('span.ad-why', f.why)),
      h('span.ad-tags', h('i.tag', 'Left alone'), h('span.ad-lbl', f.label)));
  }

  async function toggle(o, button) {
    const selected = new Set(data.import.selected);
    if (selected.has(o.key)) selected.delete(o.key); else selected.add(o.key);
    await send('import', { selected: [...selected] }, button);
  }

  // A source in a BACKLOG.md whose move aside is accepted is named where it will be.
  const whereIs = (s) => (s.to && data.changes.find((c) => c.id === `move:${s.label}`)?.decision === 'accept' ? `${s.to} (moved there from ${s.rel})` : s.rel);

  function itemRow(o) {
    return h(`div.ad-item${o.selected ? '.on' : ''}`,
      h(`button.ad-ck${o.selected ? '.on' : ''}`, { type: 'button', attrs: { 'aria-pressed': String(o.selected), 'aria-label': `Import ${o.title}` }, onclick: (e) => toggle(o, e.currentTarget) }, h('i.box')),
      h('button.ad-open', { type: 'button', onclick: () => showItem(o, true) },
        h('span.ad-t', o.title),
        h('span.ad-why', o.selected ? `Copied into the new backlog as Queued${o.sources.length > 1 ? '' : `, from ${whereIs(o.sources[0])}`}. The source stays as it is.` : `Not selected. Stays in ${whereIs(o.sources[0])}.`),
        o.sources.length > 1 ? h('span.ad-dup', h('i.tag', 'Duplicate'), ` shown once, from ${o.sources.map((s) => s.rel).join(' and ')}`) : null),
      h('span.ad-lbl', o.type));
  }

  function excludedRow(e) {
    return h('button.ad-row.ad-left', { type: 'button', onclick: () => showItem(e, false) },
      h('span.ad-open', h('span.ad-t', e.title), h('span.ad-why', e.why)),
      h('span.ad-tags', h(`i.tag${e.reason === 'declined' ? '.ink' : ''}`, REASON[e.reason] ?? e.reason)));
  }

  // ---------- the page ----------

  function paint() {
    const d = data;
    const structure = d.changes.filter((c) => !c.import);
    const importChanges = d.changes.filter((c) => c.import);
    const rewrites = importChanges.filter((c) => c.kind !== 'create' || c.id.startsWith('rows:'));
    const last = d.rounds.at(-1);
    const live = last && !last.undone ? last : null;
    const files = d.folders.reduce((n, f) => n + f.read, 0);
    const fileRows = proposalRows(structure);
    const parts = [];

    parts.push(h('header.page-h', h('div',
      h('h1', `Adopt ${d.name}`),
      h('p', d.open
        ? `Playout read ${plural(files, 'planning file')} in ${plural(d.folders.length, 'folder')} ${relTime(d.readAt)}. Nothing has changed. Each change waits for your answer, and nothing is moved or rewritten unless you accept it.`
        : 'The changes you accepted are made. The Mac made them; every screen shows the same.')),
    h('div.acts', h('button.btn', { type: 'button', onclick: (e) => send('again', { what: 'read' }, e.currentTarget) }, icon('replay'), 'Read again'))));

    if (live) parts.push(doneCard(d, live));
    const notes = recoveryCommitNote(undoneCommits(d.rounds));
    const kept = undoneKept(d.rounds);
    if (notes.length || kept.length) parts.push(undoneCard(notes, kept));
    if (d.open) {
      parts.push(settingsCard(d, Boolean(live)));
      parts.push(h('section.card.soft.ad-card',
        h('div.card-h', h('span', 'Proposed structure'), h('span.card-m', structure.length ? `${plural(fileRows.length, 'file')}. Created by default; a move or rewrite only where the plan names it.` : 'Nothing to create.')),
        h('div.ad-rows', structure.length ? fileRows.map(fileRow) : h('p.ad-none', 'Every part of the structure is there already.')),
        structure.length > 1 ? h('div.card-f', h('span.card-m', 'Answer each, or all at once.'), h('div.ad-all', ANSWERS.map(([value, words]) => h('button.btn.sm', { type: 'button', onclick: (e) => send('decide', { choices: Object.fromEntries(structure.map((c) => [c.id, value])) }, e.currentTarget) }, `${words} all`)))) : null));
      if (d.files.length) parts.push(section('left', h('span', 'Left alone ', h('em', `${d.files.length}`)), h('div.ad-rows', d.files.map(leftRow)), { start: false }));
      if (d.structureAnswered && !d.noPlanning) parts.push(importCard(d));
      if (d.structureAnswered && d.import.answer === 'yes') {
        const selected = d.offered.filter((o) => o.selected).length;
        parts.push(section('offered', h('span', 'Unstarted items ', h('em', `${selected} of ${d.offered.length} selected`)), [
          d.offered.length ? h('div.ad-sel', h('button.btn.sm', { type: 'button', onclick: (e) => send('import', { selected: d.offered.map((o) => o.key) }, e.currentTarget) }, 'Select all'), h('button.btn.sm', { type: 'button', onclick: (e) => send('import', { selected: [] }, e.currentTarget) }, 'Select none')) : null,
          h('div.ad-rows', d.offered.length ? d.offered.map(itemRow) : h('p.ad-none', 'No clearly unstarted item was found. Everything else is listed below with its reason.')),
        ]));
        parts.push(section('excluded', h('span', 'Not imported, with reasons ', h('em', `${d.excluded.length}`)), h('div.ad-rows', d.excluded.length ? d.excluded.map(excludedRow) : h('p.ad-none', 'Nothing is excluded.')), { start: false }));
      }
      if (d.structureAnswered && (d.import.answer || d.noPlanning)) parts.push(summaryCard(d, structure, importChanges, rewrites));
    }
    clear(body, parts);
    painted = true;
  }

  function settingsCard(d, locked) {
    const name = h('input.in', { value: d.name, attrs: { maxlength: 80, 'aria-label': 'Name' }, disabled: locked, onchange: (e) => send('settings', { name: e.target.value }) });
    const many = d.folders.length > 1;
    const prefix = h('input.in.mono.ad-prefix', { value: d.prefix ?? d.backlogs.find((b) => b.label === d.primary)?.prefix ?? '', attrs: { maxlength: 6, 'aria-label': 'ID letters' }, disabled: locked || d.backlogs.find((b) => b.label === d.primary)?.existing,
      onchange: (e) => send('settings', { prefix: e.target.value.trim().toUpperCase() || null }) });
    return h('section.card.soft.ad-card',
      h('div.card-h', h('span', 'Initial project settings'), h('span.card-m', locked ? 'Undo the changes made to change these.' : 'Changing one asks each change again.')),
      h('div.ad-set',
        h('div.field', h('label', 'Name'), name),
        h('div.field', h('span.lbl', 'Folders'), h('div.ad-folders', d.folders.map((f) => h('span.ad-folder', { title: f.path }, icon('folder'), h('b', f.label), h('span', shortDir(f.path)), f.label === d.primary ? h('i.tag.ink', 'primary') : null)))),
        many ? h('div.field', h('span.lbl', 'Playout’s files and the main backlog in'), h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': 'Primary folder' } }, d.folders.map((f) => h(`button${f.label === d.primary ? '.on' : ''}`, { type: 'button', disabled: locked, attrs: { role: 'radio', 'aria-checked': String(f.label === d.primary) }, onclick: (e) => send('settings', { primary: f.label }, e.currentTarget) }, f.label)))) : null,
        many ? h('div.field', h('span.lbl', 'Backlog placement'), h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': 'Backlog placement' } },
          [['primary', `One backlog in ${d.primary}`], ['each', 'One in each repository']].map(([value, words]) => h(`button${d.placement === value ? '.on' : ''}`, { type: 'button', disabled: locked, attrs: { role: 'radio', 'aria-checked': String(d.placement === value) }, onclick: (e) => send('settings', { placement: value }, e.currentTarget) }, words)))) : null,
        h('div.field', h('label', 'ID letters'), prefix, h('small', d.backlogs.map((b) => `${b.label}: next ${b.next}${b.existing ? ', from its backlog' : ''}`).join('. ')))));
  }

  function importCard(d) {
    const a = d.import.answer;
    return h('section.card.ad-card.ad-ask',
      h('div.ad-ask-b',
        h('h2', 'Import items into the Playout backlog?'),
        h('p', 'Separate from the structure above: accepting it is not a yes. Only clearly unstarted items are offered. Nothing in your files changes.')),
      h('div.ad-ask-a',
        h(`button.btn${a === 'yes' ? '.pri' : ''}`, { type: 'button', attrs: { 'aria-pressed': String(a === 'yes') }, onclick: (e) => send('import', { answer: 'yes' }, e.currentTarget) }, 'Yes, show me'),
        h(`button.btn${a === 'no' ? '.pri' : ''}`, { type: 'button', attrs: { 'aria-pressed': String(a === 'no') }, onclick: (e) => send('import', { answer: 'no', selected: [] }, e.currentTarget) }, 'No, set up without items')));
  }

  function summaryCard(d, structure, importChanges, rewrites) {
    const said = summaryWords(structure, rewrites, importChanges.filter((c) => c.kind === 'create'));
    const items = importChanges.filter((c) => c.kind === 'create' && !said.blocked.some((b) => b.id === c.id)).length;
    const postponed = structure.filter((c) => c.decision === 'postpone' || !c.decision).length;
    const declinedItems = d.import.answer === 'yes' ? d.offered.filter((o) => !o.selected).length : 0;
    const words = [
      said.counts,
      d.import.answer === 'yes' ? `${plural(items, 'item')} imported as unstarted. ${plural(declinedItems, 'unstarted item')} not selected. ${d.excluded.filter((e) => e.reason !== 'declined').length} excluded.` : 'No items imported.',
      `${postponed} postponed.`,
    ].join(' ');
    const nothing = !said.counts.match(/[1-9]/) && !items;
    return h('section.card.ad-card.ad-sum',
      h('div.card-h', h('span', nothing ? 'Nothing will change' : 'Ready to change'), h('span.card-m', 'Summary')),
      h('div.ad-sum-b',
        h('p', words),
        said.changed.length ? h('ul.ad-src.ad-changed', said.changed.map((line) => h('li', line))) : null,
        h('p.ad-k', said.promise),
        rewrites.length ? h('div.ad-rows', rewrites.map(changeRow)) : null,
        // What will not be made, each with the change it waits on: said before anything is made.
        said.notMade.length ? [h('p.ad-k', 'Will not be made'), h('ul.ad-src.ad-notmade', said.notMade.map((line) => h('li', line)))] : null),
      h('div.card-f', h('span.card-m', 'The Mac makes every change.'), h('button.btn.pri', { type: 'button', onclick: (e) => send('apply', {}, e.currentTarget).then((v) => { if (v) body.closest('.page').scrollTo({ top: 0, behavior: 'smooth' }); }) }, nothing ? 'Finish without changes' : 'Make these changes')));
  }

  function doneCard(d, round) {
    const made = round.made.length;
    const imported = round.imported.length;
    const postponed = d.changes.filter((c) => !c.import && c.decision === 'postpone').length;
    const git = d.folders.filter((f) => f.git).length;
    const committed = round.commits?.filter((c) => c.sha) ?? [];
    const commitAsk = made && git && !round.commits?.length && !notNow;
    return h('section.card.ad-card.ad-done.rise',
      h('div.card-h', h('span', made ? 'Adopted' : 'Finished'), h('span.card-m', relTime(round.at))),
      h('div.ad-sum-b',
        h('p', made ? `${plural(new Set(round.made.map((m) => m.id ?? 'project')).size - imported, 'change')} made, ${plural(imported, 'item')} imported. ${postponed ? `${postponed} postponed, offered again later.` : ''}`.trim() : 'No change was made. Your folders are as they were.'),
        round.skipped?.length ? h('ul.ad-src', round.skipped.map((s) => h('li', h('code', s.rel), ` ${s.why}`))) : null,
        // What was not imported and why stays in view, also after Import more items.
        round.excluded?.length ? section('done-excluded', h('span', 'Not imported, with reasons ', h('em', `${round.excluded.length}`)), h('div.ad-rows', round.excluded.map(excludedRow)), { start: false }) : null,
        committed.length ? h('p.ad-k', committed.map((c) => `Committed ${c.sha.slice(0, 7)} in ${c.label}.`).join(' ')) : null,
        commitAsk ? h('div.ad-commit',
          h('div', h('h3', 'Make a git commit to recover from?'), h('p', 'Separate from the changes above. It holds only the files Playout made, moved or changed. No commit is made without this.')),
          h('div.ad-ask-a', h('button.btn.pri', { type: 'button', onclick: (e) => send('commit', { consent: true }, e.currentTarget) }, 'Commit'), h('button.btn', { type: 'button', onclick: () => { notNow = true; paint(); } }, 'Not now'))) : null),
      h('div.card-f', h('div.ad-all',
        d.project ? h('button.btn.sm.pri', { type: 'button', onclick: () => navigate(`/p/${encodeURIComponent(d.project.id)}`) }, 'Open project') : null,
        postponed ? h('button.btn.sm', { type: 'button', onclick: (e) => send('again', { what: 'postponed' }, e.currentTarget) }, 'Review postponed') : null,
        h('button.btn.sm', { type: 'button', onclick: (e) => send('again', { what: 'import' }, e.currentTarget) }, d.import.answer === 'no' || !imported ? 'Import items later' : 'Import more items')),
      d.rounds.some((r) => !r.undone && r.made.length) ? h('button.btn.sm', { type: 'button', onclick: (e) => undoAll(e.currentTarget) }, icon('replay'), 'Undo all') : null));
  }

  // Undo asks first. Cancel, Escape or a tap outside leave every folder as it is.
  async function undoAll(button) {
    const sure = await dialog({
      title: 'Put every folder back as it was?',
      body: h('p.ad-note', 'Files Playout created are removed, and moved or changed files are put back. A file changed since is kept as it is.'),
      actions: [{ label: 'Cancel' }, { label: 'Undo all', primary: true, on: () => true }],
    });
    if (sure !== true) return;
    const v = await send('undo', {}, button);
    if (v) toast(v.kept?.length ? `Undone, except ${plural(v.kept.length, 'file')} changed since, kept as they are.` : 'Undone. Every folder is as it was.', { quiet: true, ms: 6000 });
  }

  // After Undo: each file it kept because it changed since, and why; and a recovery commit, which stays in Git, with
  // how to drop it. Playout runs no Git command for this.
  function undoneCard(notes, kept) {
    const cmd = (text) => h('code.ad-cmd', text);
    return h('section.card.ad-card.ad-undone.rise',
      h('div.card-h', h('span', 'Undone'), h('span.card-m', kept.length ? `${plural(kept.length, 'file')} kept as ${kept.length === 1 ? 'it is' : 'they are'}` : 'The recovery commit stays')),
      h('div.ad-sum-b',
        kept.length ? h('div.ad-note-b',
          h('p', kept.length === 1 ? 'Every folder is as it was, except one file that changed after the adoption. Undo never overwrites a newer file.' : 'Every folder is as it was, except these files that changed after the adoption. Undo never overwrites a newer file.'),
          h('ul.ad-src', kept.map((k) => h('li', h('code', k.rel), ` in "${k.label}": ${k.why}`)))) : null,
        notes.map((n) => h('div.ad-note-b',
        h('p', n.words),
        h('p.ad-k', `To drop it, run one of these in "${n.label}". Playout runs no Git command for this.`),
        h('p.ad-k', 'If it is still the latest commit there (every file stays as it is now):'), cmd(n.latest),
        h('p.ad-k', 'If commits came after it (this records the Undo as a new commit of only these files):'), cmd(n.later)))));
  }

  return () => { closeDrawer(); cleanups.forEach((fn) => fn()); };
}
