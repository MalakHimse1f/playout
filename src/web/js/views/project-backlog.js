// PL-102: a code folder's BACKLOG.md on the project page, as GET /api/projects/:p/backlog gives it
// (docs/BACKLOG-API.md section 3): each row with its status, and why a row or the whole file is read only.
// It only shows; statuses and answers change through the API, the phone or the item's own files.

import { h, plural, relTime } from '../ui.js';
import { phoneBuildBlock } from '../backlog/merge.js';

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
 * `onBuildsChange` reads the phone builds again once one was merged or discarded here.
 */
export function backlogSection(backlog, { named = false, builds = [], onBuildsChange } = {}) {
  const rows = backlog.rows ?? [];
  const blocked = rows.filter((r) => r.readOnly).length;
  return h('section.pj-bl', { attrs: { 'aria-label': named ? `Backlog of ${backlog.repo}` : 'Backlog' }, data: { repo: backlog.repo } },
    h('div.pj-lh', h('h2', 'Backlog'), named ? h('span.mono', backlog.repo) : null,
      h('span.dimmer', [plural(rows.length, 'item'), blocked && !backlog.readOnly ? `${blocked} read only` : null].filter(Boolean).join(' · '))),
    backlog.problems?.length ? h('p.bl-warn-box', { attrs: { role: 'status' } }, h('i.bl-warn-m', '!'),
      h('span', h('b', backlog.readOnly ? 'BACKLOG.md is read only. ' : 'BACKLOG.md has problems. '), words(backlog.problems),
        backlog.readOnly ? ' Playout changes nothing in it until the file is fixed.' : '')) : null,
    h('div.card.soft.pj-list', rows.length
      ? h('div.lst.pj-bl-lst', { attrs: { role: 'table' } },
        h('div.lst-h', { attrs: { role: 'row' } }, ['ID', 'Item', 'Status'].map((t) => h('span', t))),
        rows.map((r, i) => h(`div.lst-r${r.readOnly ? '.ro' : ''}`, { data: { k: `bl-${r.id ?? i}` }, style: { '--i': i }, attrs: { role: 'row' } },
          h('span.lst-n', r.id ?? '?'),
          h('span.lst-t', h('strong', r.title || 'Untitled'), r.summary ? h('span', r.summary) : null,
            r.problems?.length ? h('p.pj-bl-why', h('i.bl-warn-m', '!'),
              h('span', r.readOnly ? h('b', 'Conflict. ') : null, words(r.problems), r.readOnly ? ' Playout does not change it until the file is fixed.' : '')) : null),
          h('span.pj-bl-st', h('span.tag', r.status || 'No status'), r.readOnly ? h('span.tag.pj-ro', 'Read only') : null))))
      : h('p.pj-bl-none', 'No rows yet.')),
    phoneBuilds(builds, { onChange: onBuildsChange }));
}
