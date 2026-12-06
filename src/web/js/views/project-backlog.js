// PL-102: a code folder's BACKLOG.md on the project page, as GET /api/projects/:p/backlog gives it
// (docs/BACKLOG-API.md section 3): each row with its status, and why a row or the whole file is read only.
// It only shows; statuses and answers change through the API, the phone or the item's own files.
// PL-206: a row opens its item below the list, as GET /api/projects/:p/backlog/:id gives it (section 4): every section
// of item.md, scenarios as written, and its wireframe.html from the item-files route in a frame with no scripts.

import { api } from '../api.js';
import { clear, h, plural, prose, relTime } from '../ui.js';
import { phoneBuildBlock } from '../backlog/merge.js';

const enc = encodeURIComponent;
/** Where an item's file is served (docs/BACKLOG-API.md section 4): pages from it run no script (its policy header). */
export const itemFileUrl = (p, repo, id, file) => `/api/projects/${enc(p)}/item-files/${enc(repo)}/${enc(id)}/${String(file).split('/').map(enc).join('/')}`;

/** Markdown of one item section: code fences (scenarios) as written, the rest as prose. */
function sectionBody(text) {
  const out = [];
  let lines = [];
  let code = null;
  const flush = () => { if (lines.join('').trim()) out.push(prose(lines.join('\n'), 'prose.pj-it-p')); lines = []; };
  for (const line of String(text ?? '').split('\n')) {
    if (code) {
      if (/^\s*(?:`{3,}|~{3,})\s*$/.test(line)) { out.push(h(`pre.pj-it-code${code.lang === 'gherkin' ? '.gk' : ''}`, code.lines.join('\n'))); code = null; }
      else code.lines.push(line);
    } else if (/^\s*(?:`{3,}|~{3,})/.test(line)) {
      flush();
      code = { lang: line.replace(/^\s*[`~]+/, '').trim().toLowerCase(), lines: [] };
    } else lines.push(line);
  }
  if (code) out.push(h('pre.pj-it-code', code.lines.join('\n')));
  flush();
  return out;
}

/**
 * One item opened from the Backlog list: its type and status, each section of item.md in order, and its wireframe
 * (or current screen) as the item folder serves it, in a frame that runs no script. `onClose` closes it.
 */
export function itemReader(item, { projectId, onClose }) {
  const page = item.files?.wireframe ?? item.files?.current ?? null;
  const src = page ? itemFileUrl(projectId, item.repo, item.id, page) : null;
  const frame = src ? h('iframe.pj-it-wf', { attrs: { src, title: `${item.id} ${page}`, sandbox: 'allow-same-origin', referrerpolicy: 'no-referrer' } }) : null;
  // Same origin and no scripts in it: the page is read to give the frame its own height, so nothing scrolls twice.
  if (frame) frame.addEventListener('load', () => {
    try { const doc = frame.contentDocument?.documentElement; if (doc?.scrollHeight) frame.style.height = `${Math.min(doc.scrollHeight + 4, 2400)}px`; } catch { /* keeps its default height */ }
  });
  return h('article.card.pj-it', { attrs: { 'aria-label': `${item.id} ${item.title}` }, data: { k: `bl-item-${item.id}` } },
    h('header.pj-it-h',
      h('span.lst-n', item.id),
      h('h3', item.title || 'Untitled'),
      h('span.pj-it-tags', item.type ? h('span.tag', item.type) : null, h('span.tag', item.status || 'No status')),
      h('button.btn.sm.pj-it-x', { type: 'button', onclick: onClose }, 'Close')),
    item.problems?.length ? h('p.pj-bl-why', h('i.bl-warn-m', '!'), h('span', words(item.problems))) : null,
    (item.sections ?? []).map((s) => h('section.pj-it-s', h('h4', s.heading), sectionBody(s.text))),
    item.sections?.length || item.item ? null : h('p.pj-bl-none', 'This item has no item.md yet.'),
    frame ? h('section.pj-it-s.pj-it-wfs', h('div.pj-it-wfh', h('h4', page === 'wireframe.html' ? 'Wireframe' : 'Current screen'),
      h('a.lk', { href: src, target: '_blank', rel: 'noopener noreferrer' }, 'Open in a new tab')), frame) : null);
}

const words = (list) => `${list.map((s) => String(s).replace(/[.\s]+$/, '')).join('. ')}.`;

/**
 * The builds of this backlog's items asked for from the phone (PL-154), for the owner at the Mac: each one that ended
 * and is not merged or discarded gets the feature Review's own Ready to merge, Copy instructions, Merge back and
 * Discard (backlog/merge.js); one still building is only named. `onChange`: one was merged or discarded here.
 */
export function phoneBuilds(builds, { onChange } = {}) {
  const shown = builds.filter((b) => !b.merged && !b.discarded);
  if (!shown.length) return null;
  return h('div.pj-pbs', { attrs: { 'aria-label': 'Builds from the phone' }, data: { k: 'phone-builds' } },
    h('div.pj-lh', h('h3', 'Builds from the phone'), h('span.dimmer', plural(shown.length, 'build'))),
    shown.map((b) => h('div.card.soft.pj-pb-c', { data: { k: `pb-row-${b.id}` } },
      h('div.pj-pb-h', h('span.lst-n', b.item), h('strong', b.title || b.item),
        h('span.tag', b.state === 'running' ? 'Building' : b.ready ? 'Ready to merge' : b.state === 'done' ? 'Not ready' : b.state === 'failed' ? 'Failed' : 'Stopped'),
        h('span.dimmer', relTime(b.ended ?? b.started))),
      b.state === 'running' ? h('p.dimmer', 'Building now. Merge back and Discard are offered once it ends.') : phoneBuildBlock(b, { onDone: onChange }))));
}

/**
 * The heading and list of one backlog. `named` adds the folder label, for a project with more than one backlog;
 * `onBuildsChange` reads the phone builds again once one was merged or discarded here. With `projectId`, each row
 * with an ID opens its item under the list (PL-206); `read` is how the item is read (the API's by default).
 */
export function backlogSection(backlog, { named = false, builds = [], onBuildsChange, projectId, read = api.backlogItem } = {}) {
  const rows = backlog.rows ?? [];
  const blocked = rows.filter((r) => r.readOnly).length;
  const slot = h('div.pj-it-slot', { attrs: { 'aria-live': 'polite' } });
  let opened = null;
  const mark = (id) => slot.parentNode?.querySelectorAll('.pj-bl-lst .lst-r').forEach((el) => el.classList.toggle('on', el.dataset.k === `bl-${id}`));
  const close = () => { opened = null; clear(slot); mark(null); };
  async function open(row) {
    if (opened === row.id) return close();
    opened = row.id;
    mark(row.id);
    clear(slot, h('p.pj-bl-none', `Opening ${row.id}…`));
    try {
      const item = await read(projectId, row.id, backlog.repo);
      if (opened !== row.id) return undefined;
      clear(slot, itemReader(item, { projectId, onClose: close }));
      slot.firstChild?.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
    } catch (error) {
      if (opened === row.id) clear(slot, h('p.pj-bl-why', h('i.bl-warn-m', '!'), h('span', error.message || `${row.id} could not be read.`)));
    }
    return undefined;
  }
  const openable = (r) => Boolean(projectId && r.id);
  const title = (r) => (openable(r)
    ? h('button.pj-bl-open', { type: 'button', attrs: { 'aria-label': `Open ${r.id} ${r.title || ''}`.trim() }, onclick: (event) => { event.stopPropagation(); open(r); } }, r.title || 'Untitled')
    : h('strong', r.title || 'Untitled'));
  return h('section.pj-bl', { attrs: { 'aria-label': named ? `Backlog of ${backlog.repo}` : 'Backlog' }, data: { repo: backlog.repo } },
    h('div.pj-lh', h('h2', 'Backlog'), named ? h('span.mono', backlog.repo) : null,
      h('span.dimmer', [plural(rows.length, 'item'), blocked && !backlog.readOnly ? `${blocked} read only` : null].filter(Boolean).join(' · '))),
    backlog.problems?.length ? h('p.bl-warn-box', { attrs: { role: 'status' } }, h('i.bl-warn-m', '!'),
      h('span', h('b', backlog.readOnly ? 'BACKLOG.md is read only. ' : 'BACKLOG.md has problems. '), words(backlog.problems),
        backlog.readOnly ? ' Playout changes nothing in it until the file is fixed.' : '')) : null,
    h('div.card.soft.pj-list', rows.length
      ? h('div.lst.pj-bl-lst', { attrs: { role: 'table' } },
        h('div.lst-h', { attrs: { role: 'row' } }, ['ID', 'Item', 'Status'].map((t) => h('span', t))),
        rows.map((r, i) => h(`div.lst-r${r.readOnly ? '.ro' : ''}${openable(r) ? '.pj-bl-r' : ''}`, { data: { k: `bl-${r.id ?? i}` }, style: { '--i': i }, attrs: { role: 'row' }, onclick: openable(r) ? () => open(r) : null },
          h('span.lst-n', r.id ?? '?'),
          h('span.lst-t', title(r), r.summary ? h('span', r.summary) : null,
            r.problems?.length ? h('p.pj-bl-why', h('i.bl-warn-m', '!'),
              h('span', r.readOnly ? h('b', 'Conflict. ') : null, words(r.problems), r.readOnly ? ' Playout does not change it until the file is fixed.' : '')) : null),
          h('span.pj-bl-st', h('span.tag', r.status || 'No status'), r.readOnly ? h('span.tag.pj-ro', 'Read only') : null))))
      : h('p.pj-bl-none', 'No rows yet.')),
    slot,
    phoneBuilds(builds, { onChange: onBuildsChange }));
}
