// The two files a person writes: PROJECT.md and AGENTS.md. An editor, its rendered reading, and save.

import { clear, enter, h, modKey, plural, prose, relTime, shortDir } from '../ui.js';
import { disclosure } from '../controls.js';
import { lineDiff } from './draft.js';
import { copyText, note, repaint } from './parts.js';

/** Who reads each file, as src/server/prompt.js builds the stages today. */
const INFO = {
  'PROJECT.md': {
    id: 'product',
    title: 'The product',
    what: 'What the product is: who uses it, where it runs, what it is built with. Your CLAUDE.md for this product.',
    readers: 'Read by ground, research, facts, decisions, layout, plan, ask and set-up. Build agents get the spec and the repository’s own AGENTS.md instead.',
    skeleton: (name) => `# ${name}\n\n## Product\n- What it does, in one line.\n- Who uses it, and when.\n\n## Platforms\n- Where it ships and the oldest OS version.\n\n## Stack\n- Framework, design system, storage.\n\n## People\n- Product:\n- Engineering:\n`,
    placeholder: /^What the product is: who uses it, on which platforms, with what stack and components\.$/m,
  },
  'AGENTS.md': {
    id: 'team',
    title: 'How we work',
    what: 'How this team wants specs made: format, standards, words, what is never in scope, and what agents must stop and ask about.',
    readers: 'Read by ground, research, facts, decisions, layout, plan, ask and set-up. It outranks Playout’s own guidance where it is more specific.',
    skeleton: () => '# How this team wants specs made\n\n## Specs\n- Scenarios are written as Given, When, Then. Words on screen are part of the spec.\n\n## Scope\n- What is never in scope unless the brief asks.\n\n## States\n- What every screen must say it shows.\n\n## Engineering’s side\n- What product is never asked to choose.\n\n## Stop and ask\n- When an agent must stop and ask a person, and whom.\n',
    placeholder: /^Scenarios are written as Given, When, Then\. Words on screen are part of the spec\.$/m,
  },
};

export const fileInfo = (name) => INFO[name];

const pathOf = (project, name) => {
  const sep = project.dir?.includes('\\') ? '\\' : '/';
  return [String(project.dir ?? '').replace(/[\\/]+$/, ''), '.playout', name].join(sep);
};

const lines = (text) => (text.trim() ? text.replace(/\n+$/, '').split('\n').length : 0);

export function fileEditor(ctx, name) {
  const info = INFO[name];
  const file = () => ctx.drafts().files[name];
  const wide = () => ctx.width() >= 760;
  let mode = null; // 'write' | 'both' | 'read'; null follows the width

  const area = h('textarea.fe-ta', { spellcheck: true, attrs: { 'aria-label': name, 'aria-describedby': `fe-${info.id}-what` } });
  const preview = h('div.fe-pv', { attrs: { tabindex: '0', 'aria-label': `${name}, as it reads` } });
  const bodyBox = h('div.fe-body', area, preview);
  const modes = h('div');
  const state = h('span.fe-state', { attrs: { role: 'status', 'aria-live': 'polite' } });
  const acts = h('div.fe-acts', { data: { block: `file:${name}` } });
  const alerts = h('div.fe-alerts');
  const saveNote = disclosure({ cls: 'hs-file-note', summary: 'Add a save note', body: h('input.in', {
    attrs: { 'aria-label': `Save note for ${name}` }, oninput: (e) => { file().note = e.target.value; },
  }) });
  const pathText = h('span.mono.fe-path');
  const copy = h('button.lk.fe-copy', { type: 'button', onclick: async () => { copy.textContent = (await copyText(pathText.title)) ? 'Copied' : 'Select the path to copy it'; setTimeout(() => { copy.textContent = 'Copy path'; }, 1600); } }, 'Copy path');

  const el = h('section.st-sec.fe', { id: `st-${info.id}`, attrs: { 'aria-label': info.title } },
    h('div.st-sec-h',
      h('h2', info.title, h('em', name)),
      h('p', { id: `fe-${info.id}-what` }, info.what),
      h('p.fe-readers', info.readers)),
    h('div.fe-bar', pathText, copy, h('span.fe-sp'), modes),
    alerts,
    bodyBox,
    saveNote, h('div.fe-foot', state, acts));

  area.addEventListener('input', () => { file().type(area.value); });

  async function save() {
    if (ctx.readOnly()) return false;
    const ok = await file().save();
    if (ok) area.focus({ preventScroll: true });
    return ok;
  }

  function paintBody() {
    const f = file();
    if (area.value !== f.text) {
      const [a, b] = [area.selectionStart, area.selectionEnd];
      area.value = f.text;
      if (document.activeElement === area) area.setSelectionRange(a, b);
    }
    const shown = ctx.readOnly() ? 'read' : mode ?? (wide() ? 'both' : 'write');
    bodyBox.dataset.mode = shown;
    if (shown !== 'write') {
      const top = preview.scrollTop;
      clear(preview, f.text.trim() ? prose(f.text) : h('p.dimmer', `${name} is empty.`));
      preview.scrollTop = top;
    }
  }

  function paintModes() {
    if (ctx.readOnly()) return clear(modes);
    const items = [{ id: 'write', name: 'Write' }, ...(wide() ? [{ id: 'both', name: 'Side by side' }] : []), { id: 'read', name: 'Preview' }];
    const current = mode === 'both' && !wide() ? 'write' : mode ?? (wide() ? 'both' : 'write');
    repaint(modes, h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': `How to show ${name}` } }, items.map((m) => h(`button${m.id === current ? '.on' : ''}`, {
      type: 'button', data: { k: `${info.id}-mode-${m.id}` }, attrs: { role: 'radio', 'aria-checked': String(m.id === current) },
      onclick: () => { mode = m.id; paintModes(); paintBody(); if (m.id === 'write') area.focus(); },
    }, m.name))));
  }

  function paintFoot() {
    const f = file();
    el.classList.toggle('dirty', f.dirty());
    const added = f.dirty() ? lineDiff(f.base, f.text) : [];
    const count = (t) => added.filter((l) => l.t === t).length;
    state.textContent = ctx.readOnly() ? `Read only. ${plural(lines(f.text), 'line')}.`
      : f.saving ? 'Saving'
        : f.dirty() ? `Unsaved: ${plural(count('+'), 'line')} added, ${count('-')} removed`
          : f.saved ? `Saved ${relTime(new Date(f.saved.at).toISOString())}`
            : `Saved on disk. ${plural(lines(f.text), 'line')}.`;
    saveNote.hidden = ctx.readOnly() || !f.dirty();
    if (!f.note) saveNote.querySelector('input').value = '';
    const pristine = !ctx.readOnly() && !f.dirty() && info.placeholder.test(f.text);
    repaint(acts,
      pristine ? h('button.btn.sm', { type: 'button', data: { k: `${info.id}-skel` }, onclick: () => { f.type(info.skeleton(ctx.project().name)); paintBody(); area.focus(); area.setSelectionRange(0, 0); area.scrollTop = 0; } }, 'Start from headings') : null,
      f.dirty() && !ctx.readOnly() ? h('button.btn.sm.quiet', { type: 'button', data: { k: `${info.id}-discard` }, onclick: () => { f.discard(); area.focus(); } }, 'Discard') : null,
      ctx.readOnly() ? null : h(`button.btn.sm${f.dirty() ? '.pri' : ''}${f.saving ? '.busy' : ''}`, { type: 'button', data: { k: `${info.id}-save` }, disabled: !f.dirty() || f.saving, onclick: save }, 'Save', h('kbd', `${modKey()} S`)));
  }

  let lastAlert = '';
  function paintAlerts() {
    const f = file();
    const key = JSON.stringify([f.theirs, f.error, f.saved?.at, f.showDiff]);
    if (key === lastAlert) return;
    lastAlert = key;
    const out = [];
    if (f.theirs !== null) {
      out.push(h('div.fe-alert',
        h('p', h('b', `${name} changed on disk while you were editing.`), ' Nothing is overwritten until you choose.'),
        diffView(lineDiff(f.text, f.theirs), 'From your text to what is on disk'),
        h('div.fe-alert-a',
          h('button.btn.sm', { type: 'button', onclick: () => { f.discard(); } }, 'Use what is on disk'),
          h('button.btn.sm', { type: 'button', onclick: () => { f.keepMine(); } }, 'Keep my text'))));
    }
    if (f.error && f.theirs === null) out.push(h('div.fe-alert.err', { attrs: { role: 'alert' } }, h('p', h('b', 'Not saved. '), f.error)));
    if (f.saved && !f.dirty()) {
      const d = lineDiff(f.saved.before, f.saved.after);
      const n = (t) => d.filter((l) => l.t === t).length;
      const box = h('div.fe-alert.ok',
        h('div.fe-saved',
          h('p', h('b', `Saved ${name}. `), `${plural(n('+'), 'line')} added, ${n('-')} removed.`),
          h('button.lk', { type: 'button', attrs: { 'aria-expanded': String(Boolean(f.showDiff)) }, onclick: () => { f.showDiff = !f.showDiff; paintAlerts(); } }, f.showDiff ? 'Hide what changed' : 'What changed'),
          f.saved.receipt ? h('a.lk', { href: ctx.href('history', f.saved.receipt) }, 'View receipt') : null,
          h('button.lk', { type: 'button', onclick: () => { f.saved = null; paintAlerts(); paintFoot(); } }, 'Dismiss')),
        f.showDiff ? diffView(d) : null);
      out.push(box);
    }
    clear(alerts, out);
    for (const [i, child] of out.entries()) enter(child, { i, y: 6, blur: 5 });
  }

  const sync = () => {
    const p = ctx.project();
    pathText.title = pathOf(p, name);
    pathText.textContent = shortDir(pathText.title);
    area.readOnly = ctx.readOnly();
    paintModes();
    paintBody();
    paintAlerts();
    paintFoot();
  };

  const off = file().on(() => { paintBody(); paintAlerts(); paintFoot(); ctx.changed(); });

  return {
    id: info.id,
    el,
    sync,
    resize: () => { paintModes(); paintBody(); },
    save,
    holds: (node) => el.contains(node),
    /** Puts the cursor where writing starts: on the placeholder sentence when the file is still the default. */
    focus() {
      area.focus({ preventScroll: true });
      const m = info.placeholder.exec(area.value);
      if (m) area.setSelectionRange(m.index, m.index + m[0].length);
    },
    destroy: off,
  };
}

/** A line difference, with long unchanged runs folded away. */
export function diffView(diff, label = 'What changed') {
  const keep = diff.map((l, i) => l.t !== ' ' || diff.slice(Math.max(0, i - 2), i + 3).some((x) => x.t !== ' '));
  const rows = [];
  let skipped = false;
  diff.forEach((l, i) => {
    if (!keep[i]) { if (!skipped) rows.push(h('div.df-gap', '···')); skipped = true; return; }
    skipped = false;
    rows.push(h(`div.df-l.${l.t === '+' ? 'add' : l.t === '-' ? 'del' : 'same'}`, h('i', l.t === ' ' ? '' : l.t === '-' ? '−' : '+'), h('span', l.text || ' ')));
  });
  return h('div.df', { attrs: { 'aria-label': label, tabindex: '0' } }, rows.length ? rows : note('The two are the same.'));
}
