// PL-168: a D-NN view Playout keeps for a decision it answers (link authority "record") never stays Open unexplained.
// Decide is told why a view cannot hold the answer or could not be written, a crashed save replayed on the next read
// writes it, the item moves on from Needs decision once its last question is answered, and a view's letters never
// shift. Throwaway folders only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { parseDecision } from '../../src/core/backlog.js';
import { readItem } from '../../src/server/repository.js';
import { addProject, commitTransaction, readProject, readRecord, saveRecord } from '../../src/server/store.js';
import { projectFiles, tempDir, useHome, write } from './helpers.js';

const BACKLOG = (custom) => [
  '# Backlog', '', '## How this works', '',
  '- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed.',
  '- Done, Installed and Deployed are finished.',
  ...(custom ? ['- Custom answers: Choice Other with Own answer.'] : []),
  '', '| ID | Title | Type | Status |', '| --- | --- | --- | --- |',
  '| [SS-050](work/SS-050/) | Share a report | Bug | Needs decision |',
  '| [SS-051](work/SS-051/) | Streak badge | Bug | Queued |', '',
].join('\n');
const ITEM = (id, title) => `# ${id}: ${title}\n\nBug\n\n## Current behavior\n\nIt breaks.\n\n## Desired behavior\n\nIt works.\n\n## Definition of done\n\nIt works.\n`;
const at = '2026-12-06T10:00:00';
const VIEW = 'work/SS-050/decisions/D-01.md';

const file = (dir, rel) => path.join(dir, ...rel.split('/'));
const read = (dir, rel) => fs.readFileSync(file(dir, rel), 'utf8');
const view = (dir) => parseDecision(read(dir, VIEW), 'D-01.md', { customAnswers: true });
const listed = (dir) => readItem(dir, undefined, 'SS-050').decisions.find((d) => d.id === 'D-01');
const saved = (dir) => JSON.parse(read(dir, '.playout/features/trail-notes/record.json'));
const savedLink = (dir) => saved(dir).stage.decisions.decisions.find((d) => d.id === 'share-report').link;

/** A project whose feature answers "share-report" in Playout, viewed as SS-050 D-01, with no answer yet. */
function project(t, { custom = false } = {}) {
  useHome(t);
  const dir = tempDir(t);
  write(dir, { ...projectFiles(), 'BACKLOG.md': BACKLOG(custom), 'work/SS-050/item.md': ITEM('SS-050', 'Share a report'), 'work/SS-051/item.md': ITEM('SS-051', 'Streak badge') });
  addProject(dir);
  const label = readProject(dir).folders[0].label;
  const sample = JSON.parse(fs.readFileSync(new URL('../../samples/trail-notes/record.json', import.meta.url), 'utf8'));
  delete sample.kitPin;
  delete sample.choices['share-report'];
  const decisions = sample.stage.decisions.decisions.map((d) => (d.id === 'share-report' ? { ...d, link: { repo: label, item: 'SS-050', decision: 'D-01', authority: 'record' } } : d));
  write(dir, { '.playout/features/trail-notes/record.json': { ...sample, stage: { ...sample.stage, decisions: { ...sample.stage.decisions, decisions } } } });
  saveRecord(dir, readRecord(dir, 'trail-notes'));
  assert.equal(view(dir).outcome, 'open', 'the first save writes the Open view');
  return dir;
}

const choose = (dir, option, change = (r) => r) => {
  const record = change(readRecord(dir, 'trail-notes'));
  return saveRecord(dir, { ...record, choices: { ...record.choices, 'share-report': { option, by: 'Lane', at } } });
};

test('Answer the file can\'t hold: own words without a Custom answers line leave the file Open, and Decide is told why', (t) => {
  const dir = project(t, { custom: false });
  const backlog = read(dir, 'BACKLOG.md');
  assert.equal(listed(dir).view, null, 'an Open view of an open decision holds what there is');
  choose(dir, '_own', (r) => ({ ...r, own: { ...r.own, 'share-report': { text: 'Both, on paper first.' } } }));
  assert.equal(view(dir).status, 'Open');
  const d = listed(dir);
  assert.equal(d.view.open, true);
  assert.match(d.view.why, /^the answer is in your own words, and BACKLOG\.md has no “Custom answers” line, so the file cannot hold it/);
  assert.equal(read(dir, 'BACKLOG.md'), backlog, 'the item still waits on its question');
});

test('an option the view has no letter for leaves it Open and says which; letters added since are kept in the link', (t) => {
  const dir = project(t, { custom: true });
  choose(dir, 'print', (r) => ({ ...r, extra: { ...r.extra, options: { ...r.extra?.options, 'share-report': [{ id: 'print', name: 'Print it', then: 'It prints.' }] } } }));
  assert.equal(view(dir).status, 'Open');
  assert.deepEqual(listed(dir).view, { open: true, why: 'the file has no letter for “Print it”. Pick an option it lists, or add one for “Print it” to its Options' });
  assert.deepEqual(savedLink(dir).options, { A: 'text-copy', B: 'report-link', C: 'print' });
});

test('once Playout answers an item\'s last open question, the item moves on from Needs decision', (t) => {
  const dir = project(t, { custom: true });
  const OPEN = '# D-02: Totals\n\nStatus: Open\n\n## Question\nShow totals?\n\n## Options\n- A: Yes\n- B: No\n\nRecommendation: A. Simpler.\n\n## Answer\n';
  write(dir, { 'work/SS-050/decisions/D-02.md': OPEN });
  const backlog = read(dir, 'BACKLOG.md');
  choose(dir, 'report-link');
  assert.deepEqual([view(dir).status, view(dir).answer.choice], ['Decided', 'B']);
  assert.equal(listed(dir).view, null);
  assert.equal(read(dir, 'BACKLOG.md'), backlog, 'D-02 is still open');
  write(dir, { 'work/SS-050/decisions/D-02.md': `${OPEN.replace('Status: Open', 'Status: Decided')}\nChoice: A\nDecided: 2026-12-06\n` });
  saveRecord(dir, readRecord(dir, 'trail-notes'));
  assert.equal(read(dir, 'BACKLOG.md'), backlog.replace('| Bug | Needs decision |', '| Bug | Queued |'), 'only its Status cell changed');
});

test('moving the item on changes only its Status cell: a BOM stays, and a BACKLOG.md that is not UTF-8 is left as it is', (t) => {
  const dir = project(t, { custom: true });
  const backlog = file(dir, 'BACKLOG.md');
  const bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), fs.readFileSync(backlog)]);
  fs.writeFileSync(backlog, bom);
  choose(dir, 'report-link');
  assert.deepEqual(fs.readFileSync(backlog), Buffer.from(bom.toString('utf8').replace('| Bug | Needs decision |', '| Bug | Queued |'), 'utf8'), 'the BOM is kept');

  const other = project(t, { custom: true });
  const latin = Buffer.concat([fs.readFileSync(file(other, 'BACKLOG.md')), Buffer.from('Caf\xe9\n', 'latin1')]);
  fs.writeFileSync(file(other, 'BACKLOG.md'), latin);
  choose(other, 'report-link');
  assert.equal(view(other).status, 'Decided');
  assert.deepEqual(fs.readFileSync(file(other, 'BACKLOG.md')), latin, 'bytes Playout cannot read as UTF-8 are never rewritten');
});

test('a view\'s letters never shift when options are removed or reordered, also when the file is made again', (t) => {
  const dir = project(t, { custom: true });
  const extra = (r) => ({ ...r, extra: { ...r.extra, options: { ...r.extra?.options, 'share-report': [{ id: 'print', name: 'Print it', then: 'It prints.' }] } } });
  saveRecord(dir, extra(readRecord(dir, 'trail-notes')));
  assert.deepEqual(savedLink(dir).options, { A: 'text-copy', B: 'report-link', C: 'print' });
  // Decide drafts the decisions again: the first option is gone, the others swap, and the link is not drafted.
  const record = readRecord(dir, 'trail-notes');
  const decisions = record.stage.decisions.decisions.map((d) => {
    if (d.id !== 'share-report') return d;
    const { link, ...rest } = d;
    return { ...rest, options: [{ id: 'print', name: 'Print it', then: 'It prints.' }, d.options.find((o) => o.id === 'report-link')] };
  });
  fs.rmSync(file(dir, VIEW));
  saveRecord(dir, { ...record, extra: { ...record.extra, options: {} }, stage: { ...record.stage, decisions: { ...record.stage.decisions, decisions } } }, { op: 'stage', args: { stage: 'decisions' } });
  assert.deepEqual(savedLink(dir).options, { A: 'text-copy', B: 'report-link', C: 'print' }, 'a removed option keeps its letter, so none is given again');
  assert.deepEqual(view(dir).options.map((o) => [o.letter, o.text.split('.')[0]]), [['B', 'Share report link'], ['C', 'Print it']]);
  choose(dir, 'print');
  assert.equal(view(dir).answer.choice, 'C');
});

test('a save that crashed after its record was written brings the view up to date when the next read replays it', (t) => {
  const dir = project(t, { custom: true });
  const record = readRecord(dir, 'trail-notes');
  const next = { ...record, choices: { ...record.choices, 'share-report': { option: 'report-link', by: 'Lane', at } } };
  assert.throws(() => commitTransaction(dir, { featureRecord: { id: 'trail-notes', record: next }, afterFiles: () => { throw new Error('simulated crash'); } }), /simulated crash/);
  assert.equal(view(dir).status, 'Open', 'the crash came before the view was written');
  readRecord(dir, 'trail-notes');
  assert.deepEqual([view(dir).status, view(dir).answer.choice], ['Decided', 'B']);
});

test('a view that could not be written, or was changed since, says so in Decide', (t) => {
  const dir = project(t, { custom: true });
  // Read only: a file on Windows, its folder elsewhere (a rename replaces a read-only file there).
  const locked = process.platform === 'win32' ? file(dir, VIEW) : path.dirname(file(dir, VIEW));
  if (process.getuid?.() === 0) return t.skip('root writes anything');
  fs.chmodSync(locked, process.platform === 'win32' ? 0o444 : 0o555);
  t.after(() => { try { fs.chmodSync(locked, process.platform === 'win32' ? 0o666 : 0o755); } catch { /* removed already */ } });
  choose(dir, 'report-link');
  assert.equal(view(dir).status, 'Open');
  assert.deepEqual(listed(dir).view, { open: false, why: 'Playout may not write it: the file or its folder is read-only' });
  fs.chmodSync(locked, process.platform === 'win32' ? 0o666 : 0o755);
  saveRecord(dir, readRecord(dir, 'trail-notes'));
  assert.equal(view(dir).answer.choice, 'B');
  assert.equal(listed(dir).view, null);
  write(dir, { [VIEW]: read(dir, VIEW).replace('Choice: B', 'Choice: A') });
  assert.deepEqual(listed(dir).view, { open: false, why: 'it was changed since Playout wrote it, and the next save of the feature writes it again' });
});
