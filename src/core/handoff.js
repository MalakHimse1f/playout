// A backlog item handed to any coding agent, in any harness, that knows nothing about Playout: what the item is,
// where its documents are, where it stands now, and how to tell Playout how it went. The Backlog's Copy button
// puts this text on the clipboard. Pure functions: they run in the server and in the browser.
//
// `itemState` is the one place that says where an item stands for the copied text, the verdict on its scenario
// after a build included (core/verdicts.js).

import { blockers } from './plan.js';
import { orderComments, planOrders, scenarios, sliceNumber, specVersion } from './record.js';
import { NOT_RENDERED, OUT_OF_DATE, REPORT_FOLDER, literal, orderAnswers, orderChanges, renderOrder } from './render.js';
import { UPDATE_FOLDER, orderUpdates, updateTemplate } from './updates.js';
import { sliceReview, verdictOf } from './verdicts.js';

/** "Habit tracker" → "HT". The prefix of the keys people see on work orders: HT-1, HT-2. */
export function featureKey(title) {
  const words = String(title ?? '').split(/[^\p{L}\p{N}]+/u).filter(Boolean);
  const key = words.length > 1 ? words.slice(0, 3).map((w) => w[0]).join('') : (words[0] ?? 'WO').slice(0, 2);
  return key.toUpperCase();
}

const day = (at) => String(at ?? '').slice(0, 10);
const quote = (text) => `"${String(text ?? '').replace(/\s+/g, ' ').trim()}"`;
const list = (items) => items.join(', ');
const titled = (o, key) => `${key(o.id)} ${quote(o.title)}`;

/**
 * Where one work order stands, as plain lines for an agent.
 * facts: { builds: out/builds.json, review: review.json, running: ids being built now, reports: open reports on it }.
 * An earlier slice's review is not this slice's, so it is left out (verdicts.js, sliceReview).
 */
export function itemState(record, orderId, facts = {}) {
  const { builds = [], running = [], reports = [] } = facts;
  const review = sliceReview(record, facts.review);
  const orders = planOrders(record);
  const order = orders.find((o) => o.id === orderId);
  if (!order) return { state: 'gone', lines: ['This work order is no longer in the plan.'] };
  const prefix = featureKey(record.title);
  const key = (id) => `${prefix}-${orders.findIndex((o) => o.id === id) + 1}`;
  const stored = record.orders[orderId] ?? { state: 'draft' };
  const stateOf = (id) => record.orders[id]?.state ?? 'draft';
  const verdict = order.scenario ? verdictOf(record, order.scenario) : null;
  const open = (blockers(orders).get(orderId) ?? []).map((b) => orders.find((o) => o.id === b.id)).filter((o) => o && stateOf(o.id) !== 'done');
  const updates = orderUpdates(record, orderId);
  const outside = updates.find((u) => u.applied && !u.undone);
  const lines = [];
  let state;

  if (running.includes(orderId)) {
    state = 'building';
    lines.push('Playout is building it right now. Do not start it at the same time.');
  } else if (stored.state === 'done') {
    // Built is done only once its scenario is met, or a person accepted it as it is.
    const shown = verdict?.shown ?? 'met';
    state = ['met', 'accepted'].includes(shown) ? 'done' : shown === 'missed' ? 'missed' : 'unchecked';
    const said = outside?.status === 'done' ? `${outside.by} reported it done from outside Playout on ${day(outside.taken)}` : null;
    if (state === 'done') lines.push(said ? `Done. ${said}.` : 'Done: built and marked done in Playout.');
    else if (state === 'missed') lines.push(`Built${said ? ` (${said})` : ''}, but it does not meet its scenario yet. See the verdict below.`);
    else lines.push(`Built${said ? ` (${said})` : ''}, but not confirmed against the spec yet. ${shown === 'unknown' ? 'Playout could not check it, and a person looks at it.' : 'Playout checks it after a build.'}`);
  } else if (stored.state === 'question') {
    state = 'question';
    lines.push(`Held by an open question: ${quote(stored.question)} Do not build it until a person answers in Playout.`);
  } else if (stored.state === 'held') {
    state = 'held';
    const asked = orders.filter((o) => o.id !== orderId && stateOf(o.id) === 'question' && waitsOn(orders, orderId, o.id));
    if (asked.length) lines.push(`Held: it waits on the open question on ${list(asked.map((o) => titled(o, key)))}.`);
    else if (outside?.status === 'blocked') lines.push(`Held: ${outside.by} stopped on it from outside Playout: ${quote(outside.why)}`);
    else lines.push('Held: a person said not to start it yet.');
  } else if (open.length) {
    state = 'waiting';
    lines.push(`Waiting for ${list(open.map((o) => titled(o, key)))}, not done yet. Build ${open.length === 1 ? 'that' : 'those'} first, or ask the person you work for.`);
  } else {
    state = 'ready';
    lines.push('Ready: nothing it waits for is open.');
  }
  if (order.owner === 'person') lines.push('The plan gives it to a person first. Check with them before you build it.');

  // A settled question is part of the order now: the builder gets the answer here and in the order's "Answered".
  for (const answer of orderAnswers(record, orderId)) lines.push(`A question on it is settled. Build to the answer: ${answer}`);
  const changed = orderChanges(record, orderId);
  if (changed.length) lines.push(`${changed.length === 1 ? 'One line changed' : `${changed.length} lines changed`} since it was last built. The order lists ${changed.length === 1 ? 'it' : 'them'} under "Changed since you last saw it".`);
  const comments = orderComments(record, order).filter((c) => !(c.on.kind === 'order' && c.text === stored.question));
  if (comments.length) lines.push(`${comments.length === 1 ? 'One open comment applies' : `${comments.length} open comments apply`}. The order has ${comments.length === 1 ? 'it' : 'them'} under "Still open".`);
  if (reports.length) lines.push(`${reports.length === 1 ? 'A wrong line was reported and waits' : `${reports.length} wrong lines were reported and wait`} for a person: ${list(reports.map((r) => quote(r.line)))}.`);

  const build = [...builds].reverse().find((b) => b.orders?.includes(orderId));
  if (build) {
    const reply = build.reply ?? {};
    const ran = (build.checks ?? reply.checks ?? []).map((c) => `${c.cmd ?? c.name} ${c.ok ? 'passed' : 'failed'}`);
    lines.push(`Last build in Playout, ${day(build.at)}: ${reply.done ? 'finished' : 'not finished'}.${reply.summary ? ` ${quote(reply.summary)}` : ''}${ran.length ? ` Checks: ${list(ran)}.` : ''}`);
    const asked = [...(reply.questions ?? []), ...(reply.engineering ?? []).map((e) => e.question)].filter((q) => q?.trim());
    if (!reply.done && asked.length) lines.push(`It asked: ${list(asked.map(quote))}`);
  }
  if (review && (!build || String(review.at ?? '') >= String(build.at ?? ''))) {
    const checks = (review.checks ?? []).map((c) => `${c.name} ${c.ok === null ? 'not run' : c.ok ? 'passed' : 'failed'}`);
    const findings = review.review?.findings ?? [];
    const verdict = review.review && !review.review.error ? ` The reviewing agent said ${review.review.verdict === 'pass' ? 'pass' : 'fix first'}, with ${findings.length === 1 ? 'one finding' : `${findings.length} findings`} for the whole feature.` : '';
    lines.push(`Last review of the feature, ${day(review.at)}: ${checks.length ? `checks ${list(checks)}.` : 'no checks ran.'}${verdict}`);
  }
  lines.push(...verdictLines(record, verdict));
  const last = updates[0];
  if (last && last !== outside && !last.applied) lines.push(`An update from ${last.by} on ${day(last.taken)} changed nothing: ${last.reason}`);
  if (outside?.undone) lines.push(`A person undid ${outside.by}'s update on ${day(outside.undone.at)}.`);
  return { state, lines };
}

const EVIDENCE_WORDS = { test: 'test', code: 'code', screen: 'screen' };

/** The verdict on an order's scenario after a build, as lines: what was found, the evidence, and what a person did. */
function verdictLines(record, v) {
  if (!v || (v.shown === 'none' && !v.why)) return [];
  const at = day(record.verdicts?.at);
  const screens = new Map(); // a screen in several targets and states is named once
  for (const e of v.evidence.filter((x) => x.kind === 'screen')) {
    const name = e.where.split(',')[0];
    screens.set(name, [...(screens.get(name) ?? []), e.target && e.state ? `${e.target} ${e.state}` : e.where.split(',').slice(1).join(',').trim()]);
  }
  const evidence = [
    ...v.evidence.filter((e) => e.kind !== 'screen').map((e) => `${EVIDENCE_WORDS[e.kind] ?? e.kind} ${e.where}${e.note ? ` (${e.note})` : ''}`),
    ...[...screens].map(([name, states]) => `screen ${name} (${states.filter(Boolean).join(', ')})`),
  ];
  const lines = [];
  if (v.shown === 'accepted') lines.push(`Its scenario ${quote(v.title)} was not met${v.v === 'unknown' ? ' or could not be checked' : ''}, and ${v.call.by} accepted it as it is on ${day(v.call.at)}: ${quote(v.call.why)} Leave it as it is.`);
  else if (v.shown === 'none') lines.push(`The last verdict on its scenario ${quote(v.title)} is out of date: ${v.why}`);
  else {
    const said = v.call && v.call.call === v.shown ? `${v.call.by} looked on ${day(v.call.at)} and says` : `Playout checked it against the spec on ${at}:`;
    const word = { met: 'met', missed: 'missed', unknown: 'could not be checked' }[v.shown];
    lines.push(`${said} its scenario ${quote(v.title)} is ${word}.${v.why && v.shown !== 'met' ? ` ${quote(v.why)}` : ''}`);
    if (evidence.length && v.shown !== 'met') lines.push(`Evidence: ${list(evidence)}.`);
  }
  const sent = (record.verdicts?.rounds ?? []).filter((r) => r.scenarios?.includes(v.id));
  const round = sent.at(-1);
  if (round && v.shown !== 'met') lines.push(`It went back to a builder in Playout on ${day(round.at)}${round.by && round.by !== 'playout' ? `, sent by ${round.by}` : ''}. ${round.ok ? 'That round finished.' : 'That round did not finish.'}`);
  if (v.shown === 'missed') lines.push('A person decides what happens next: accept it, change the spec, or have it built again. If you build it again, report it done the same way.');
  return lines;
}

// Whether order `id` waits on `on`, directly or through another order.
function waitsOn(orders, id, on, seen = new Set()) {
  const order = orders.find((o) => o.id === id);
  if (!order || seen.has(id)) return false;
  seen.add(id);
  return order.waits.includes(on) || order.waits.some((w) => waitsOn(orders, w, on, seen));
}

const fence = (lines) => ['```', ...lines, '```'];

/**
 * The text a person copies for one work order.
 * where: the files on this machine, { order, wires, spec, review, code: [{ label, dir }], project, updates, command },
 * each written fresh before the copy. With `outOfDate` (the order's file, which could not be written again) in place
 * of `order`, the order is written into the text and the file is said to be out of date (PL-169). Without it (a
 * visitor, or files that could not be written) the order is
 * written into the text, and the rest is named inside the project's `.playout` folder.
 * drawn: the current picture files in the feature's wires folder, by name; stale: those there that are older than the
 * layout. A drawing in neither is said to be missing, one in stale to be out of date.
 */
export function renderHandoff(record, settings, orderId, { state, where = null, drawn, stale } = {}) {
  const orders = planOrders(record);
  const order = orders.find((o) => o.id === orderId);
  if (!order) throw new Error(`There is no work order "${orderId}".`);
  const key = `${featureKey(record.title)}-${orders.indexOf(order) + 1}`;
  const out = `.playout/features/${record.id}/out`;
  const version = specVersion(record);
  const linked = drawn ? renderOrder(record, settings, orderId, { drawn, stale }) : '';
  const gaps = [linked.includes(NOT_RENDERED) && 'some did not render', linked.includes(OUT_OF_DATE) && 'some are out of date'].filter(Boolean);
  const read = where
    ? [
      where.outOfDate
        ? `- The work order is below. Its file, ${where.outOfDate}, is out of date: Playout could not write it again, so do not follow that file. The order says what a person should be able to do and see, what not to build, and when it is done.`
        : `- The work order: ${where.order}. It says what a person should be able to do and see, what not to build, and when it is done.`,
      order.screens.length ? `- The drawings it names: ${where.wires}${gaps.length ? ` (${gaps.join(' and ')}, and the work order says which)` : ''}` : null,
      where.spec ? `- The spec of the whole feature: ${where.spec}` : null,
      where.review ? `- The last review: ${where.review}` : null,
      ...(where.code ?? []).map((c, i, all) => `- ${all.length > 1 ? `Code (${c.label})` : 'The code'}: ${c.dir}`),
    ]
    : [
      `- The work order is below. Its drawings are in \`${out}/wires/\` and the spec of the whole feature is \`${out}/spec.md\`, in the project's folder on the machine that runs Playout.`,
    ];
  const updatesAt = where ? where.updates : `the project's \`${UPDATE_FOLDER}/\` folder`;
  const lines = [
    `# ${key}: ${order.title}`,
    '',
    `A work order from Playout, where the feature ${quote(record.title)} was planned (order \`${order.id}\`, spec version ${version}). Build it in your own way. How you work and commit is up to you and the person you work for.`,
    '',
    '## Read first',
    '',
    ...read.filter(Boolean),
    '',
    '## Where it stands',
    '',
    ...state.lines.map((line) => `- ${line}`),
    '',
    '## When you finish or stop',
    '',
    `Tell Playout how it went: write a file ending in \`.md\` in ${updatesAt} with these lines.`,
    '',
    ...fence(updateTemplate(record, orderId, (where?.code ?? []).map((c) => c.label))),
    '',
    ...(where?.command ? [`Or run: \`${where.command} update "${where.project}" --order ${order.id} --spec ${version} --status done --did "..." --checks "..."${where.code?.length > 1 ? ' --folders "..."' : ''}\``, ''] : []),
    'Playout does not need to be running. It shows the order as done, or held with your question or reason, and a person can undo it. You cannot change the spec this way.',
    '',
    `If a line of the order is wrong or cannot work, do not edit the order. Report it as its last section says, in \`${REPORT_FOLDER}/\`${where?.command ? ` or with \`${where.command} report\`` : ''}.`,
  ];
  if (!where) lines.push('', '## The work order', '', renderOrder(record, settings, orderId, { wires: `${out}/wires`, drawn, stale }));
  else if (where.outOfDate) lines.push('', '## The work order', '', renderOrder(record, settings, orderId, { wires: where.wires.replace(/[\\/]+$/, ''), drawn, stale }));
  return `${lines.join('\n').replace(/\n{3,}/g, '\n\n').trim()}\n`;
}

/** The text for a scenario of the list that has no work order: one that needs no build work, or one in slice 2. */
export function renderScenarioHandoff(record, scenarioId, { later = false, where = null } = {}) {
  const s = scenarios(record, later ? 2 : 1).find((x) => x.id === scenarioId);
  if (!s) throw new Error(`There is no scenario "${scenarioId}" here.`);
  const spec = where?.spec ?? `\`.playout/features/${record.id}/out/spec.md\` in the project's folder on the machine that runs Playout`;
  return `${[
    `# Scenario: ${s.title}`,
    '',
    `From Playout, where the feature ${quote(record.title)} was planned (spec version ${specVersion(record)}).`,
    '',
    '## Where it stands',
    '',
    later ? `- In slice ${sliceNumber(record) + 1}: decided and priced, and not to be built until slice ${sliceNumber(record)} ships.` : '- It needs no build work. Someone checks it when the slice is released.',
    '',
    `Given ${s.given}`,
    `When ${s.when}`,
    `Then ${s.own ? literal(s.then) : s.then}`,
    '',
    `The spec of the whole feature: ${spec}`,
  ].join('\n')}\n`;
}
