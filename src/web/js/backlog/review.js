// What a review found (review.json, as src/server/review.js writes it): a verdict for every scenario, the fix
// rounds, the project's checks as Playout ran them, the part ids in the source, screenshots against wireframes,
// and the reviewing agent's findings.

import { skeleton } from '../chrome.js';
import { poseText } from '../steps/common.js';
import { h, icon, plural, relTime } from '../ui.js';
import { checkCommands, commandText } from './commands.js';
import { keyChip, viewButton } from './list.js';
import { primary, reason } from './pane.js';
import { checkName, tally } from './progress.js';
import { took } from './runs.js';
import { asSentence } from '/core/legible.js';
import { sliceAt } from '/core/record.js';
import { builtSince, reviewSettings, sliceHasBuild } from '/core/verdicts.js';
import { countWords, pictureName, roundsBlock, sendAll, verdictList, verdictState } from './verdicts.js';
import { nextRound, signoffLine, signoffPage } from './signoff.js';
import { mergeBlock } from './merge.js';

export { pictureName };

const AREAS = { scenario: 'Scenarios', layout: 'Layout', code: 'Code', simplicity: 'Simplicity', tests: 'Tests' };
const SEVERITY = ['blocker', 'major', 'minor'];

/** "1 of 3 checks passed", "0 of 1 checks passed, 2 not run". A check that was not run is neither. */
function checksPassed(checks) {
  const t = tally(checks);
  return `${t.passed} of ${t.ran} checks passed${t.notRun ? `, ${t.notRun} not run` : ''}`;
}

export function reviewHeadline(rv, record = null) {
  // With the record, a person's calls count too: a scenario they accepted or judged met.
  const vs = record?.verdicts ? verdictState(record) : null;
  const bits = [
    vs ? `${vs.counts.met + vs.counts.accepted} of ${vs.items.length} scenarios met or accepted`
      : rv.scenarios?.length ? `${rv.scenarios.filter((s) => s.v === 'met').length} of ${rv.scenarios.length} scenarios met` : null,
    rv.checks?.length ? checksPassed(rv.checks) : 'no checks ran',
    rv.uncovered?.length ? `${rv.uncovered.join(' and ')} not covered by any check` : null,
    rv.unknown_folders?.length ? `unknown folder in update: ${rv.unknown_folders.join(', ')}` : null,
    rv.parts ? `${rv.parts.found} of ${rv.parts.total} drawing IDs located` : null,
    rv.shots ? (rv.shots.not_run ? 'screenshots not taken' : `${rv.shots.ok} of ${rv.shots.total} screenshots`) : null,
  ];
  return `Reviewed: ${bits.filter(Boolean).join(', ')}.`;
}

/** Whether the app was built again after this review. */
const stale = (rv, record) => builtSince(record, rv.at);

const section = (title, count, ...body) => h('section.bl-rv-s', h('h2', title, count != null ? h('em', count) : null), ...body);
const meter = (found, total) => h('div.meter.bl-meter', h('i', { style: { '--v': total ? found / total : 0 } }));

function tile(label, value, sub, bad) {
  return h(`div.bl-tile${bad ? '.bad' : ''}`, h('span', label), h('b', value), h('small', sub));
}

function checkList(rv, ctx) {
  return h('ul.bl-checks', rv.checks.map((c) => (c.not_run ? h('li.skip',
    h('div.bl-check-h',
      h('i.bl-mark', 'not run'),
      h('b', checkName(c)),
      h('code', { title: c.cmd }, c.cmd)),
    h('p.dimmer', `Not started: ${c.not_run}.`)) : h(`li${c.ok ? '.ok' : '.bad'}`,
    h('div.bl-check-h',
      h('i.bl-mark', c.ok ? 'passed' : 'failed'),
      h('b', checkName(c)),
      h('code', { title: c.cmd }, c.cmd),
      h('span.bl-n', took(c.ms)),
      c.ok ? null : h('span.bl-n', c.timed_out ? 'timed out' : c.code == null ? 'did not start' : `exit ${c.code}`)),
    c.output?.trim()
      // a failed check starts open; the key carries the review, so a new one starts over
      ? ctx.fold({ key: `check:${rv.at}:${c.folder ?? ''}:${c.name}`, cls: 'bl-out', open: !c.ok, summary: `Last ${plural(c.output.trim().split('\n').length, 'line')} of output`, body: () => h('pre', c.output.trim()) })
      : h('p.dimmer', 'It printed nothing.')))),
  // A folder the feature's builds changed that has no check: nothing above proves the work there (PL-029).
  (rv.uncovered ?? []).map((label) => h('li.skip',
    h('div.bl-check-h', h('i.bl-mark', 'not covered'), h('b', label)),
    h('p.dimmer', 'The build changed this folder, and it has no check. Set its commands in the project’s settings.'))),
  // A name an outside update gave that no folder has: every folder's checks ran (PL-083).
  (rv.unknown_folders ?? []).map((name) => h('li.skip',
    h('div.bl-check-h', h('i.bl-mark', 'unknown'), h('b', `Unknown folder in update: ${name}`)),
    h('p.dimmer', 'No folder of the project has this label, so every folder’s checks ran.'))));
}

function partsBlock(rv, model, ctx) {
  const { parts } = rv;
  if (!parts) return section('Parts', null, h('p.bl-p', 'There is no layout, so there are no part ids to look for.'));
  const layout = ctx.s.view.record.stage.layout;
  const known = new Map((layout?.parts ?? []).map((p) => [p.id, p]));
  const missing = parts.list.filter((p) => !p.found);
  const found = parts.list.filter((p) => p.found);
  return section('Drawing IDs in source', `${parts.found} of ${parts.total}`,
    meter(parts.found, parts.total),
    h('p.bl-p', 'These matches help locate controls. Use scenario evidence to check their behavior and placement.'),
    missing.length
      ? h('div.bl-missing', h('h3', `${missing.length} IDs not located`),
        h('ul', missing.map((p) => {
          const orders = (model?.items ?? []).filter((x) => x.order.parts.includes(p.id));
          return h('li', h('code', p.id), h('span', known.get(p.id)?.name ?? ''), h('small', { title: known.get(p.id)?.built_with ?? '' }, known.get(p.id)?.built_with ?? ''), h('span.bl-chips', orders.map((x) => keyChip(x, ctx.open))));
        })))
      : h('p.bl-p', h('b', 'Every part of the wireframes is in the source.')),
    found.length ? ctx.fold({
      key: `found:${rv.at}`, cls: 'bl-more-d', summary: `${found.length} found, and where`,
      body: () => h('ul.bl-found', found.map((p) => h('li', h('code', p.id), h('span', p.files.join(', '))))),
    }) : null);
}

function shotsBlock(rv, ctx) {
  const { shots, pictures } = rv;
  if (!shots) return section('Screens beside the wireframes', null, h('p.bl-p', 'There is no layout, so there is nothing to compare.'));
  if (shots.not_run) return section('Screens beside the wireframes', 'not run', h('p.bl-p', `No screenshot was taken: ${shots.not_run}.`));
  const layout = ctx.s.view.record.stage.layout;
  const byScreen = new Map();
  for (const shot of shots.list) byScreen.set(shot.screen, [...(byScreen.get(shot.screen) ?? []), shot]);
  const compared = shots.list.filter((s) => ctx.files.has(`compare/${pictureName(s.screen, s.target, s.state)}`)).length;
  const label = (s) => poseText(s.target, s.state, ctx.s.kits);
  const figure = (s, screenName) => {
    const name = pictureName(s.screen, s.target, s.state);
    const compare = `compare/${name}`;
    const wire = `out/wires/${name}`;
    if (ctx.files.has(compare)) {
      return h('a.bl-shot', { href: ctx.files.url(compare), target: '_blank', rel: 'noopener', title: `Open ${screenName}, ${label(s)}: wireframe beside the built app` },
        h('span.bl-shot-i', h('img', { src: ctx.files.url(compare), loading: 'lazy', alt: `${screenName}, ${label(s)}: wireframe beside the built app` })),
        h('span.bl-shot-c', label(s), s.ok ? null : h('em', 'from an earlier picture')));
    }
    return h('div.bl-shot.none',
      h('span.bl-shot-i', h('span', s.ok ? 'Taken, not compared' : 'No screenshot')),
      h('span.bl-shot-c', label(s), s.error ? h('em', { title: s.error }, s.error) : null,
        s.ok && s.file && ctx.files.has(`shots/${s.file}`) ? h('a.lk', { href: ctx.files.url(`shots/${s.file}`), target: '_blank', rel: 'noopener' }, 'Screenshot') : null,
        ctx.files.has(wire) ? h('a.lk', { href: ctx.files.url(wire), target: '_blank', rel: 'noopener' }, 'Wireframe') : null));
  };
  // screens with a picture first: they are the ones a person can look at
  const screens = [...byScreen].sort((a, b) => Number(b[1].some((s) => s.ok)) - Number(a[1].some((s) => s.ok)));
  return section('Screens beside the wireframes', `${shots.ok} of ${shots.total}`,
    meter(shots.ok, shots.total),
    h('p.bl-p', `${shots.ok} of ${shots.total} screenshots were taken and ${compared} can be compared. `,
      ctx.files.has('compare/index.html') ? h('a.lk', { href: ctx.files.url('compare/index.html'), target: '_blank', rel: 'noopener' }, 'All comparisons on one page') : null),
    pictures && !pictures.ok ? h('p.bl-warn', h('b', 'The pictures are incomplete. '), pictures.error) : null,
    screens.map(([id, list]) => {
      const name = layout?.screens.find((s) => s.id === id)?.name ?? id;
      const any = list.some((s) => s.ok || ctx.files.has(`compare/${pictureName(s.screen, s.target, s.state)}`));
      if (!any) {
        return h('div.bl-screen.bare', h('h3', name), h('p', `No screenshot in ${list.map(label).join(', ')}.${list[0].error ? ` ${list[0].error}` : ''}`));
      }
      return h('div.bl-screen', h('h3', name, h('em', `${list.filter((s) => s.ok).length} of ${list.length}`)), h('div.bl-shots', list.map((s) => figure(s, name))));
    }));
}

function findingsBlock(rv, ctx) {
  const review = rv.review;
  if (!review) {
    return section('Reviewing agent', null, h('p.bl-p', reviewSettings(ctx.s.project.settings).agent ? 'It did not run in this review.' : 'None ran: the project turned it off. Every scenario then waits for a person to look.'));
  }
  if (review.error) return section('Reviewing agent', 'failed', h('p.bl-warn', h('b', 'The reviewing agent did not finish. '), review.error));
  const findings = [...(review.findings ?? [])].sort((a, b) => SEVERITY.indexOf(a.sev) - SEVERITY.indexOf(b.sev));
  return section('Reviewing agent', findings.length ? plural(findings.length, 'finding') : 'no findings',
    h('p.bl-p', h('b', review.verdict === 'pass' ? 'Its verdict: pass.' : 'Its verdict: fix first.')),
    Object.entries(AREAS).filter(([area]) => findings.some((f) => f.area === area)).map(([area, name]) => h('div.bl-area',
      h('h3', name, h('em', String(findings.filter((f) => f.area === area).length))),
      h('ul', findings.filter((f) => f.area === area).map((f) => h('li',
        h(`span.tag${f.sev === 'minor' ? '' : '.ink'}`, f.sev),
        h('div', h('p', f.what), h('code', f.where), f.scenario ? h('p.bl-fix', h('b', 'Scenario: '), scenarioTitle(ctx, f.scenario)) : null, h('p.bl-fix', h('b', 'Fix: '), f.fix))))))),
    review.notes?.length ? h('ul.bl-ul.bl-notes', review.notes.map((t) => h('li', t))) : null);
}

function fixBlock(rv) {
  if (!rv.fix) return null;
  const before = rv.before;
  return section('Fix round', rv.fix.ok ? 'done' : 'not finished',
    h('p.bl-p', `${plural(rv.fix.findings.length, 'blocker or major finding')} went to one build call, and the checks ran again. `, rv.fix.reply?.summary ?? ''),
    before ? h('p.bl-p', `Before the fix: ${[checksPassed(before.checks), before.parts ? `${before.parts.found} of ${before.parts.total} parts` : null, before.shots ? (before.shots.not_run ? 'screenshots not taken' : `${before.shots.ok} of ${before.shots.total} screenshots`) : null].filter(Boolean).join(', ')}.`) : null);
}

const scenarioTitle = (ctx, id) => ctx.s.view.scenarios[1].find((s) => s.id === id)?.title ?? id;

const DOING = {
  compare: 'Now looking for part ids and drawing the wireframes to compare. This takes a moment.',
  reviewer: 'A reviewing agent is reading the code and the screens and gives every scenario a verdict.',
  fix: 'A builder is working on what the review found missed. Then Playout runs the checks and the review again.',
};

function runningBlock(ctx) {
  const live = ctx.live;
  return section('Running now', live.round ? `fix round ${live.round.n}` : null,
    h('ul.bl-progress', live.checks.map((c) => h(`li.${c.state}`, h('i'), h('b', checkName(c)), h('code', c.cmd), h('span', c.state === 'running' ? 'running' : c.text)))),
    DOING[live.doing] ? h('p.bl-p', DOING[live.doing]) : null,
    live.round?.scenarios?.length ? h('p.bl-p', 'Sent back: ', live.round.scenarios.map((id) => scenarioTitle(ctx, id)).join('; '), '.') : null,
    !live.checks.length && !live.doing ? h('p.bl-p', 'Starting.') : null,
    h('div.bl-act', h('button.btn.sm', { type: 'button', disabled: live.stopping, onclick: ctx.stop }, live.stopping ? 'Stopping' : 'Stop the review')));
}

/** Every scenario against the spec: what needs a person first, then the rest, with the fix rounds. */
function specBlock(ctx) {
  const vs = verdictState(ctx.s.view.record);
  if (!vs.verdicts && !vs.built) return null;
  const vctx = ctx.verdicts;
  if (!vs.verdicts) {
    return section('Against the spec', 'not checked yet', h('p.bl-p', 'Every work order is built. A review gives each scenario a verdict: met, missed, or could not be checked.'), verdictList(vs, vctx));
  }
  return section('Against the spec', countWords(vs.counts),
    h(`p.bl-p${vs.needs.length || vs.checksFailed ? '.vd-state' : ''}`, h('b', `${vs.label}. `),
      vs.stale ? 'Built again since this review: run it again to check what is there now.'
        : vs.needs.length ? [
          vs.counts.missed ? 'Accept a miss with a reason, change the spec, or send it back to a builder.' : null,
          vs.counts.unknown ? 'Look at what could not be checked and say whether it is met.' : null,
        ].filter(Boolean).join(' ')
          : vs.checksFailed ? 'The project’s own checks fail when Playout runs them.'
            : vs.finished ? 'Every scenario is met or accepted, and the checks pass.' : ''),
    verdictList(vs, vctx),
    h('div.bl-act', sendAll(vs, vctx), signoffLine(vs, ctx)),
    mergeBlock(vs, ctx),
    nextRound(vs, ctx),
    roundsBlock(vs, vctx, { onStop: ctx.stop }));
}

/**
 * The review redrew the pictures and could not write the exported orders again: they link the earlier ones (PL-115).
 * In plain words, with the file names and never a path or the system's message: a result an older Playout saved
 * carries only that message, so it is not shown (PL-169).
 */
export function ordersWarning(rv) {
  if (!rv.orders || rv.orders.ok) return null;
  const files = rv.orders.files ?? [];
  const why = rv.orders.why ? `${asSentence(rv.orders.why)} ` : '';
  if (!files.length) return h('p.bl-warn', h('b', 'The orders were not written again. '), `${why}Export again to update them.`);
  const one = files.length === 1;
  return h('p.bl-warn', h('b', `${files.join(', ')} ${one ? 'was' : 'were'} not written again. `), `${why}Export again to update ${one ? 'it' : 'them'}.`);
}

/**
 * An earlier slice's review, kept as history while the current slice has none (PL-258): when it was made, and a link
 * that opens it as it was. The file stays where it is until this slice's first review replaces it.
 */
function earlierReview(ctx, record) {
  const rv = ctx.files.earlier;
  if (!rv) return null;
  const n = sliceAt(record, rv.at);
  const when = relTime(rv.at);
  return h('p.bl-earlier', `${n ? `Slice ${n}` : 'An earlier slice'} was reviewed${when ? ` ${when}` : ''}. `,
    h('a.lk', { href: ctx.files.url('review.json'), target: '_blank', rel: 'noopener' }, n ? `Open slice ${n}’s review` : 'Open its review',
      h('span.sr', ' (opens in a new tab)')));
}

export function reviewPage(model, ctx) {
  const rv = ctx.files.review;
  const record = ctx.s.view.record;
  const reviewing = ctx.live?.kind === 'review';
  if (ctx.walk && record.verdicts && !reviewing && !builtSince(record, record.verdicts.at)) return signoffPage(ctx);
  const top = h('header.bl-page-h',
    h('div.bl-page-t', viewButton(model, 'review', ctx.view), h('h1', 'Review')),
    h('p', rv ? `The built app held against the project’s checks and the wireframes, ${relTime(rv.at)}.` : 'The built app, held against the project’s checks and the wireframes.'));
  if (ctx.files.errors.review) {
    return [top,
      reviewing ? runningBlock(ctx) : null,
      h('div.bl-empty', h('h3', 'The review could not be read'), h('p', ctx.files.errors.review), h('button.btn.sm', { type: 'button', onclick: ctx.reload }, 'Try again'))];
  }
  if (!rv) {
    if (ctx.files.loading && !reviewing) return [top, skeleton(6)];
    const layout = record.stage.layout;
    const commands = checkCommands(ctx.s.project.settings);
    const states = layout?.screens.reduce((n, s) => n + s.states.length, 0) ?? 0;
    return [top,
      reviewing ? runningBlock(ctx) : h('div.bl-empty.bl-start', h('h3', 'Not reviewed yet'),
        h('p', 'A review changes nothing unless the project asks for a fix round. It measures:'),
        h('ul.bl-will',
          h('li', h('b', plural(commands.length, 'check command')), commands.length ? h('span', commands.map((c) => h('code', commandText(c)))) : h('span', 'none set in project settings')),
          h('li', h('b', plural(layout?.parts.length ?? 0, 'part id')), h('span', 'looked for in the source')),
          h('li', h('b', plural(states, 'screenshot')), h('span', `${plural(layout?.screens.length ?? 0, 'screen')} in every state, each put beside its wireframe`)),
          h('li', h('b', reviewSettings(ctx.s.project.settings).agent ? 'A reviewing agent' : 'No reviewing agent'), h('span', reviewSettings(ctx.s.project.settings).agent ? 'gives every scenario a verdict: met, missed, or could not be checked' : 'turned off in project settings: every scenario waits for a person to look')),
          h('li', h('b', reviewSettings(ctx.s.project.settings).rounds ? plural(reviewSettings(ctx.s.project.settings).rounds, 'fix round') : 'No fix round'), h('span', reviewSettings(ctx.s.project.settings).rounds ? 'at most, for what is missed, then it stops and asks you' : 'misses wait for you'))),
        earlierReview(ctx, record)),
      specBlock(ctx),
    ];
  }
  const checked = tally(rv.checks);
  const verdict = rv.review ? (rv.review.error ? 'Failed' : rv.review.verdict === 'pass' ? 'Pass' : 'Fix') : 'None';
  const vs = verdictState(record);
  const metOrAccepted = vs.counts.met + vs.counts.accepted;
  return [
    top,
    reviewing ? runningBlock(ctx) : null,
    stale(rv, record) ? h('p.bl-warn', h('b', 'Built again since this review. '), 'Run it again to measure what is there now.') : null,
    ordersWarning(rv),
    specBlock(ctx),
    h('div.bl-tiles',
      tile('Scenarios met', `${metOrAccepted} of ${vs.items.length}`, vs.needs.length ? `${vs.needs.length} need you` : vs.counts.none ? `${vs.counts.none} not checked` : 'none missed', vs.needs.length > 0),
      tile('Checks passed', rv.checks.length ? `${checked.passed} of ${checked.ran}` : 'None set', !rv.checks.length ? 'no commands ran' : rv.uncovered?.length ? `${rv.uncovered.join(' and ')} not covered` : checked.notRun ? `${checked.notRun} not run` : took(rv.checks.reduce((n, c) => n + c.ms, 0)), checked.failed > 0),
      tile('Drawing IDs in source', rv.parts ? `${rv.parts.found} of ${rv.parts.total}` : 'No layout', rv.parts ? `${rv.parts.total - rv.parts.found} IDs not located` : ''),
      rv.shots?.not_run
        ? tile('Screenshots', 'Not run', rv.shots.not_run, false)
        : tile('Screenshots', rv.shots ? `${rv.shots.ok} of ${rv.shots.total}` : 'No layout', rv.shots ? `${rv.shots.total - rv.shots.ok} missing` : '', rv.shots && rv.shots.ok < rv.shots.total),
      tile('Reviewing agent', verdict, rv.review?.findings ? plural(rv.review.findings.length, 'finding') : rv.review?.error ? 'see below' : 'did not run', verdict === 'Fix' || verdict === 'Failed')),
    section('Checks', rv.checks.length ? `${checked.passed} of ${checked.ran}${checked.notRun ? `, ${checked.notRun} not run` : ''}${rv.uncovered?.length ? `, ${rv.uncovered.length} ${rv.uncovered.length === 1 ? 'folder' : 'folders'} not covered` : ''}` : 'none', rv.checks.length || rv.uncovered?.length || rv.unknown_folders?.length ? checkList(rv, ctx) : h('p.bl-p', 'The project has no build, test or screens command.')),
    findingsBlock(rv, ctx),
    fixBlock(rv),
    partsBlock(rv, model, ctx),
    shotsBlock(rv, ctx),
  ];
}

export function reviewPane(model, ctx) {
  const rv = ctx.files.review;
  const { gate, live } = ctx;
  const failed = tally(rv?.checks).failed;
  const unread = ctx.files.errors.review;
  const vs = verdictState(ctx.s.view.record);
  const title = live?.kind === 'review' ? (live.round ? `Fix round ${live.round.n}` : 'Reviewing') : unread ? 'The review could not be read' : !rv ? 'Not reviewed yet'
      : vs.needs.length ? vs.label
        : failed ? `${plural(failed, 'check')} failed`
          : vs.signoff ? 'Slice accepted'
          : vs.finished ? (vs.counts.accepted ? 'Every scenario is met or accepted' : 'Every scenario is met')
            : rv.review?.verdict === 'fix' ? 'Checks pass, findings to fix'
              : (rv.shots && rv.shots.ok < rv.shots.total) ? 'Checks pass, screenshot gaps remain'
                : 'Checks pass';
  return [
    h('div.sec', h('div.sec-k', h('span', 'Review'), rv ? h('span.tag', relTime(rv.at)) : null), h('h3', title),
      h('p', live?.kind === 'review' ? 'The checks run in the repository, one after the other.' : unread ? 'Running the review again writes a new one.' : rv ? reviewHeadline(rv, ctx.s.view.record) : 'Build first, then review. The review runs the project’s own commands in its repository.')),
    rv?.parts ? h('div.sec', { style: { '--d': 1 } }, h('h4', 'How to read it'),
      h('ul.kv',
        h('li', h('b', 'Scenarios'), ' each get a verdict: met, missed, or could not be checked. Nothing counts as finished while one is missed or has none.'),
        h('li', h('b', 'Checks'), ' are the project’s commands, run by Playout. Pass means exit code 0.', tally(rv.checks).notRun ? ' One that was not run counts as neither passed nor failed.' : null),
        h('li', h('b', 'Parts'), ' are the ids the wireframes name. A missing one was likely not built, or not labelled.'),
        h('li', h('b', 'Screens'), ' open large in a new tab, wireframe on the left, app on the right.'))) : null,
    h('div.sec-act',
      // Nothing is offered to run before the slice has a build (PL-135). With no review the headline says to build first.
      // An earlier slice's review is not this slice's (PL-258, files.js), so `rv` is this slice's or none.
      sliceHasBuild(ctx.s.view.record) || live?.kind === 'review' ? [
        primary(live?.kind === 'review' ? 'Reviewing' : rv ? 'Run review again' : 'Run review', ctx.review, gate.review),
        reason(gate.review, ctx)] : rv || unread ? reason(gate.review, ctx) : null,
      h('button.btn.wide', { type: 'button', onclick: () => ctx.view('all') }, icon('back'), 'Work orders')),
  ];
}
