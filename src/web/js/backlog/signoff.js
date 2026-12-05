// Sign-off after a build: the reviewer steps through every built scenario, its screens beside their wireframes,
// then accepts the slice (record.sliceSignoff, core/verdicts.js signoffOf). The walk is kept by the Backlog step
// while its Review page is open: ctx.walk is { i, seen } or null, ctx.walkTo(walk) changes it.

import { poseText } from '../steps/common.js';
import { h, plural, relTime } from '../ui.js';
import { countWords, pictureName, verdictList, verdictRow, verdictState } from './verdicts.js';

/** The line on the Review page: the sign-off when there is one, else the way into the walk-through. */
export function signoffLine(vs, ctx) {
  if (vs.signoff) {
    return h('p.bl-p.so-done', h('b', 'Slice accepted. '), `${vs.signoff.by} signed it off ${relTime(vs.signoff.at)}. `,
      h('button.lk', { type: 'button', onclick: () => ctx.walkTo({ i: 0, seen: new Set() }) }, 'See the sign-off'));
  }
  if (!vs.verdicts || vs.stale) return null;
  return h('button.btn.sm', { type: 'button', data: { k: 'so-start' }, onclick: () => ctx.walkTo({ i: 0, seen: new Set([vs.items[0]?.id]) }) }, 'Walk through for sign-off');
}

function picture(path, label, ctx, missing) {
  return h('figure.so-pic',
    h('figcaption', h('b', label)),
    path && ctx.files.has(path)
      ? h('a', { href: ctx.files.url(path), target: '_blank', rel: 'noopener' }, h('img', { src: ctx.files.url(path), alt: label, loading: 'lazy' }))
      : h('p.vd-none', missing));
}

/** Every screen of a scenario: the built app on the left, its wireframe on the right. */
function screens(item, ctx) {
  const list = item.evidence.filter((e) => e.kind === 'screen');
  if (!list.length) return h('p.vd-none', 'No screen shows this scenario, so there is no picture to look at.');
  return list.map((e) => {
    const name = pictureName(e.screen, e.target, e.state);
    return h('div.so-screen',
      h('h3', `${e.where.split(',')[0]}, ${poseText(e.target, e.state, ctx.kits)}`),
      h('div.so-pair',
        picture(e.shot ? `shots/${e.file ?? name}` : null, 'Built screen', ctx, e.note ?? 'No screenshot'),
        picture(`out/wires/${name}`, 'Wireframe', ctx, 'The wireframe is not drawn yet. Run the review again to draw it.')));
  });
}

async function accept(ctx) {
  if (await ctx.actions.applyOp('signOffSlice')) ctx.walkTo({ ...ctx.walk });
}

/** The walk-through page, or the accepted slice once it is signed off. */
export function signoffPage(ctx) {
  const vctx = ctx.verdicts;
  const vs = verdictState(ctx.s.view.record);
  const back = h('button.lk', { type: 'button', onclick: () => ctx.walkTo(null) }, 'Back to the review');
  if (vs.signoff) {
    return [
      h('header.bl-page-h.so-region', h('span.so-k', 'Sign-off'), h('h1', 'Slice accepted'),
        h('p', `${vs.signoff.by} signed it off ${relTime(vs.signoff.at)}, after walking through ${plural(vs.items.length, 'scenario')}.`), back),
      h('section.bl-rv-s', h('h2', 'Scenarios', h('em', countWords(vs.counts))), verdictList(vs, vctx)),
    ];
  }
  const { items } = vs;
  const i = Math.min(ctx.walk.i, items.length - 1);
  const item = items[i];
  if (!item) return [h('header.bl-page-h', h('h1', 'Sign-off'), h('p', 'There is no scenario to walk through.'), back)];
  const seen = ctx.walk.seen;
  const go = (n) => { seen.add(items[n].id); ctx.walkTo({ i: n, seen }); };
  const unseen = items.length - items.filter((x) => seen.has(x.id)).length;
  const why = !vs.finished ? `${vs.label}.` : unseen ? `Look at every scenario first: ${plural(unseen, 'scenario')} not seen yet.` : null;
  return [
    h('header.bl-page-h.so-region',
      h('span.so-k', 'Sign-off', h('em', `Scenario ${i + 1} of ${items.length}`)),
      h('h1', `Scenario: ${item.title}`),
      h('dl.vd-then', h('dt', 'Then'), h('dd', item.then)),
      back),
    verdictRow(item, vctx, { title: false, evidence: false }),
    h('section.so-screens', screens(item, vctx)),
    h('div.bl-act.so-acts',
      h('button.btn', { type: 'button', data: { k: 'so-prev' }, disabled: i === 0, onclick: () => go(i - 1) }, 'Previous scenario'),
      h('button.btn', { type: 'button', data: { k: 'so-next' }, disabled: i === items.length - 1, onclick: () => go(i + 1) }, 'Next scenario'),
      h('button.btn.pri', { type: 'button', data: { k: 'so-accept' }, disabled: Boolean(why), onclick: () => accept(ctx) }, 'Accept slice'),
      why ? h('small', why) : null),
  ];
}
