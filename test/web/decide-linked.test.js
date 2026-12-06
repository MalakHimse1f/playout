// PL-058: Decide shows a linked backlog item's D-NN files by link and answers them through the API from their
// revision. An outside edit is shown and keeps the person's answer; a conflict or a file Playout answers is read only.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('Decide answers a linked D-NN by its revision, keeps the answer over an outside edit, and never writes a conflict', { skip }, async (t) => {
  const dir = tempDir(t);
  const linked = new URL('../../src/web/js/decide/linked.js', import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { createLinked } from ${JSON.stringify(linked)};
        import { linkedItems as linkedTargets } from '/core/record.js';
        const decision = (id, revision, extra = {}) => ({
          id, name: id + '.md', title: 'Weekly first', status: 'Open', open: true, question: 'Weekly or monthly?',
          options: [{ letter: 'A', text: 'Weekly' }, { letter: 'B', text: 'Monthly' }], recommendation: 'A',
          answer: { choice: null }, outcome: 'open', problems: [], revision, authority: 'backlog', writable: true, conflict: null, links: [], ...extra,
        });
        let file = { repo: 'app', id: 'SS-040', title: 'Coach charts', customAnswers: false, decisions: [decision('D-01', 'r1'), decision('D-02', 'q1', { authority: 'record', writable: false, links: [{ feature: 'charts', decision: 'totals', title: 'Show totals', authority: 'record' }] })] };
        const sent = [];
        const deps = {
          item: async (p, id, repo) => structuredClone({ ...file, asked: [p, id, repo] }),
          answer: async (p, id, d, body, repo) => {
            sent.push({ p, id, d, body, repo });
            if (body.base !== file.decisions[0].revision) { const e = new Error('This changed. Review the latest version.'); e.status = 409; throw e; }
            file.decisions[0] = decision('D-01', 'r3', { status: 'Decided', open: false, outcome: 'option', writable: false, answer: { choice: body.choice, decided: '2026-12-05', note: body.note ?? null } });
            return { decision: file.decisions[0] };
          },
        };
        const record = { link: { repo: 'app', item: 'SS-040' }, stage: { decisions: { decisions: [{ id: 'totals', link: { repo: 'app', item: 'SS-040', decision: 'D-02', authority: 'record' } }] } } };
        const host = document.createElement('main');
        document.body.append(host);
        let key = 'app|SS-040|D-01';
        const opened = [];
        const L = createLinked({ projectId: () => 'habits', record: () => record, paint: () => host.replaceChildren(L.outline(key, () => {}) ?? '', L.card(key)), openDecision: (id, feature) => opened.push([id, feature]), deps });
        await L.refresh();
        const outline = host.querySelector('.dc-linked').textContent;
        const click = (sel) => host.querySelector(sel).click();
        click('.dc-lopt');                       // pick A
        host.querySelector('.dc-lnote-field').value = 'only coaches';
        host.querySelector('.dc-lnote-field').dispatchEvent(new Event('input'));
        // An agent edits the file meanwhile: the next read shows it and keeps the answer, and Save waits for consent.
        file.decisions[0] = decision('D-01', 'r2', { question: 'Weekly or monthly, for coaches?' });
        await L.refresh();
        const afterEdit = { text: host.querySelector('.dc-lcard').textContent, saveDisabled: host.querySelector('.dc-lact .btn.pri').disabled, note: host.querySelector('.dc-lnote-field').value };
        [...host.querySelectorAll('.dc-lnote button')].find((b) => b.textContent === 'Answer from this version').click();
        host.querySelector('.dc-lact .btn.pri').click();
        await new Promise((r) => setTimeout(r, 30));
        const saved = host.querySelector('.dc-lcard').textContent;
        // Someone else answers first: the refusal shows, the saved answer is highlighted, and the unsent one is kept as words.
        file.decisions[0] = decision('D-01', 'r4');
        await L.refresh();
        click('.dc-lopt:nth-child(2)');
        host.querySelector('.dc-lnote-field').value = 'mine';
        host.querySelector('.dc-lnote-field').dispatchEvent(new Event('input'));
        file.decisions[0] = decision('D-01', 'r5', { status: 'Decided', open: false, outcome: 'option', writable: false, answer: { choice: 'A', decided: '2026-12-05', note: null } });
        host.querySelector('.dc-lact .btn.pri').click();
        await new Promise((r) => setTimeout(r, 30));
        const first = { text: host.querySelector('.dc-lcard').textContent, on: host.querySelector('.dc-lopt.on b')?.textContent, form: host.querySelectorAll('.dc-lnote-field').length, who: L.inspector(key).map((el) => el.textContent).join(' ') };
        key = 'app|SS-040|D-02';
        await L.refresh();
        const record2 = { text: host.querySelector('.dc-lcard').textContent, enabled: host.querySelectorAll('.dc-lopt:not(:disabled)').length };
        host.querySelector('.dc-lnote button').click();
        // Playout rewrote its own view after the feature chose (PL-107): a new revision, but not an outside edit.
        file.decisions[1] = decision('D-02', 'q1b', { authority: 'record', writable: false, own: true, status: 'Decided', open: false, outcome: 'option', answer: { choice: 'B', decided: '2026-12-05', note: null }, links: file.decisions[1].links });
        await L.refresh();
        const view = host.querySelector('.dc-lcard').textContent;
        file.decisions[1] = decision('D-02', 'q2', { conflict: 'it is linked from two features', writable: false });
        await L.refresh();
        const conflict = { text: host.querySelector('.dc-lcard').textContent, enabled: host.querySelectorAll('.dc-lopt:not(:disabled)').length, who: L.inspector(key).map((el) => el.textContent).join(' ') };
        document.querySelector('output').textContent = JSON.stringify({ targets: linkedTargets(record), outline, afterEdit, sent, saved, first, record2, view, opened, conflict });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const raw = stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&');
  const result = JSON.parse(raw);
  assert.equal(result.error, undefined);
  assert.deepEqual(result.targets, [{ repo: 'app', item: 'SS-040' }], 'the item link and the decision link name one item, read once');
  assert.match(result.outline, /SS-040 Coach charts/);
  assert.match(result.outline, /D-01 Weekly first\s*Open/);
  assert.match(result.outline, /D-02 Weekly first\s*Answered in Playout/);

  assert.match(result.afterEdit.text, /Changed outside Playout/);
  assert.match(result.afterEdit.text, /Weekly or monthly, for coaches\?/, 'the file as it is now');
  assert.match(result.afterEdit.text, /started on an older version of this file and is kept/);
  assert.equal(result.afterEdit.saveDisabled, true, 'not sent over the newer file without the person saying so');
  assert.equal(result.afterEdit.note, 'only coaches', 'the note is kept');

  assert.deepEqual(result.sent[0], { p: 'habits', id: 'SS-040', d: 'D-01', body: { base: 'r2', choice: 'A', note: 'only coaches' }, repo: 'app' }, 'one answer, from the revision shown');
  assert.match(result.saved, /Decided 2026-12-05: option A\. Note: only coaches/);
  assert.doesNotMatch(result.saved, /Changed outside Playout/, 'Playout\'s own save is not an outside edit');

  assert.match(result.first.text, /This changed\. Review the latest version\./, 'the refusal shows');
  assert.match(result.first.text, /Decided 2026-12-05: option A/, 'with the answer that was saved first');
  assert.match(result.first.text, /started on an older version of this file and is kept: option B, note: mine\./, 'the unsent answer stays readable');
  assert.equal(result.first.on, 'A', 'the saved answer is highlighted, not the unsaved letter');
  assert.equal(result.first.form, 0);
  assert.match(result.first.who, /Decided in this file\./);
  assert.doesNotMatch(result.first.who, /Saving here/);

  assert.match(result.record2.text, /read-only view\. The answer is written in Playout, in “Show totals”/);
  assert.equal(result.record2.enabled, 0);
  assert.match(result.view, /Decided 2026-12-05: option B/);
  assert.doesNotMatch(result.view, /Changed outside Playout/, 'Playout\'s own view of its answer is not an outside edit');
  assert.deepEqual(result.opened, [['totals', 'charts']]);
  assert.match(result.conflict.text, /Conflict\. It is linked from two features/);
  assert.match(result.conflict.who, /No one until the conflict is fixed\./);
  assert.equal(result.conflict.enabled, 0, 'a conflict is shown read only');
});

test('a feature decision linked to a D-NN the file answers says so, opens it, and warns before a choice there', () => {
  const read = (rel) => fs.readFileSync(new URL(`../../src/web/js/${rel}`, import.meta.url), 'utf8');
  const decide = read('steps/decide.js');
  assert.match(read('decide/canvas.js'), /h\('p\.dc-dwhy', decision\.why\),\n\s*env\.linkNote\?\.\(decision\),/, 'on the decision\'s own card');
  const note = /function linkNote\(d\) \{([\s\S]*?)\n    \}/.exec(decide)?.[1] ?? '';
  assert.match(note, /Linked to \$\{l\.item\} \$\{l\.decision\}/);
  assert.match(note, /Choosing here too creates a conflict/);
  assert.match(note, /openLinked\(linkKey\(l\)\)/);
  const choose = /\n    async function choose\(([\s\S]*?)\n    \}\n/.exec(decide)?.[1] ?? '';
  const own = /\n    async function saveOwn\(([\s\S]*?)\n    \}\n/.exec(decide)?.[1] ?? '';
  for (const body of [choose, own]) {
    assert.ok(body.indexOf('await confirmLinked(d)') > 0 && body.indexOf('await confirmLinked(d)') < body.indexOf('const before = record()'), 'asked before anything is written');
  }
  const confirm = /async function confirmLinked\(d\) \{([\s\S]*?)\n    \}/.exec(decide)?.[1] ?? '';
  assert.match(confirm, /\(record\(\)\.choices\[d\.id\] && !record\(\)\.choices\[d\.id\]\.from\)\) return true/, 'once chosen here, the conflict is shown already; a choice the file answers (PL-106) still warns');
  assert.match(confirm, /\{ label: 'Cancel' \}/);
});

// PL-166: a backlog link Playout cannot follow says so on the decision, instead of claiming the file answers it.
test('a feature decision whose backlog link names no item ID, no D-NN or a missing file shows the problem and offers Unlink', () => {
  const read = (rel) => fs.readFileSync(new URL(`../../src/web/js/${rel}`, import.meta.url), 'utf8');
  const decide = read('steps/decide.js');
  const note = /function linkNote\(d\) \{([\s\S]*?)\n    \}\n/.exec(decide)?.[1] ?? '';
  assert.match(note, /R\.backlogLinkProblem\(d\.link, linked\.itemOf\(d\.link\.repo, d\.link\.item\)\)/, 'the one rule, with the item as Decide read it');
  const problem = note.indexOf('if (problem)');
  assert.ok(problem > 0 && problem < note.indexOf('if (!l)'), 'checked before an unreadable link falls through to nothing, or to "answered there"');
  assert.match(note.slice(problem), /Problem: \$\{problem\}\. This decision stays open until the link is fixed or removed\./);
  assert.match(note.slice(problem, note.indexOf('if (!l)')), /onclick: \(\) => unlink\(d\) \}, 'Unlink'/);
  assert.match(read('decide/linked.js'), /const itemOf = \(repo, id\) => items\.find\(\(item\) => item\.repo === repo && item\.id === id\);/);
});

// PL-166: the Note of a D-NN answer is the file's: Decide shows it on the chosen option, with no field to change it here.
test('a choice its linked D-NN answers shows the file\'s note read only, never in a note field Playout would refuse', () => {
  const decide = fs.readFileSync(new URL('../../src/web/js/steps/decide.js', import.meta.url), 'utf8');
  const section = /function noteSection\(d, o, chosen, how\) \{([\s\S]*?)\n    \}\n/.exec(decide)?.[1] ?? '';
  const fromFile = section.indexOf('if (chosen && now?.from)');
  assert.ok(fromFile > 0 && fromFile < section.indexOf("h('textarea.ta.dc-note-field'"), 'answered by the file: decided before any note field is drawn');
  const branch = section.slice(fromFile, section.indexOf('\n      }', fromFile));
  assert.match(branch, /now\.note \? h\('div\.sec'/, 'the file\'s note, when it has one');
  assert.match(branch, /`Written in \$\{now\.from\.item\} \$\{now\.from\.decision\}\. Change it there; it travels with the choice into the spec\.`/);
  assert.doesNotMatch(branch, /textarea|saveNote|button/, 'nothing here changes it');
});

// PL-109: a decision is linked by hand to an Open, unlinked D-NN of the feature's own item, and unlinked.
test('a decision card offers a link to an Open backlog question of the feature\'s item, and an Unlink once linked', () => {
  const read = (rel) => fs.readFileSync(new URL(`../../src/web/js/${rel}`, import.meta.url), 'utf8');
  const decide = read('steps/decide.js');
  const note = /function linkNote\(d\) \{([\s\S]*?)\n    \}/.exec(decide)?.[1] ?? '';
  assert.match(note, /if \(d\?\.link \|\| !linkable\(\)\.length\) return null;/, 'offered only to an unlinked decision, when there is a question to link');
  assert.match(note, /'Link to a backlog question'/);
  assert.match(note, /onclick: \(\) => unlink\(d\) \}, 'Unlink'/);
  assert.match(note, /no option here/, 'letters the link cannot map are said before an answer');
  const linkable = /const linkable = \(\) => \{([\s\S]*?)\n    \};/.exec(decide)?.[1] ?? '';
  assert.match(linkable, /item\.repo === t\.repo && item\.id === t\.item && d\.outcome === 'open' && d\.authority === 'backlog' && !d\.conflict && !d\.links\?\.length/);
  assert.match(decide, /await actions\.linkDecision\(d\.id, picked\); linked\.refresh\(\); return true;/, 'a refusal stays in the chooser');
  const chooser = /async function linkTo\(d\) \{([\s\S]*?)\n    \}/.exec(decide)?.[1] ?? '';
  assert.doesNotMatch(chooser, /clear\(pick/, 'a pick marks the buttons in place, so focus stays');
  assert.match(chooser, /b\.setAttribute\('aria-checked', String\(on\)\)/);
  assert.match(chooser, /ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1/);
  assert.match(decide, /await actions\.linkDecision\(d\.id, null\);/);
  assert.match(read('state.js'), /api\.linkDecision\(p, f, decisionId, \{ base: state\.feature\?\.revision, decision: file \}\)/, 'from the revision on screen');
  assert.match(read('api.js'), /linkDecision: \(p, f, d, body\) => put\(`\$\{F\(p, f\)\}\/decisions\/\$\{enc\(d\)\}\/link`, body\)/);
});

// PL-105: an Open D-NN of a linked item marks Decide as needing the person, read from the backlogs the store holds.
test('Decide shows as needing the person while a linked D-NN is Open', { skip }, async (t) => {
  const dir = tempDir(t);
  const steps = new URL('../../src/web/js/steps/index.js', import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>addEventListener('error', (event) => { document.querySelector('output').textContent = JSON.stringify({ error: event.message }); });</script>
      <script type="module">
        import { stepModule } from ${JSON.stringify(steps)};
        const step = stepModule('decide');
        const backlogs = (open) => ({ app: { repo: 'app', rows: [{ id: 'SS-040', decisions: [{ id: 'D-01', status: open ? 'Open' : 'Decided', open }] }] } });
        const view = (record) => ({ record, has: {}, facts: [], path: [] });
        const byItem = view({ link: { repo: 'app', item: 'SS-040' }, choices: {}, stage: {} });
        const byDecision = view({ choices: {}, stage: { decisions: { decisions: [{ id: 'totals', link: { repo: 'app', item: 'SS-040', decision: 'D-01', authority: 'backlog' } }] } } });
        const other = view({ link: { repo: 'app', item: 'SS-041' }, choices: {}, stage: {} });
        // Answered in Playout (authority "record"): the file still says Open until something rewrites it.
        const ours = (extra) => view({ ...extra, choices: { totals: { option: 'A' } }, stage: { decisions: { decisions: [{ id: 'totals', link: { repo: 'app', item: 'SS-040', decision: 'D-01', authority: 'record' } }] } } });
        const two = { app: { repo: 'app', rows: [{ id: 'SS-040', decisions: [{ id: 'D-01', open: true }, { id: 'D-02', open: true }] }] } };
        document.querySelector('output').textContent = JSON.stringify({
          byItem: step.status(byItem, { backlogs: backlogs(true) }),
          byDecision: step.status(byDecision, { backlogs: backlogs(true) }),
          decided: step.status(byItem, { backlogs: backlogs(false) }),
          unread: step.status(byItem, { backlogs: {} }),
          other: step.status(other, { backlogs: backlogs(true) }),
          answeredHere: step.status(ours({}), { backlogs: backlogs(true) }),
          otherFileOpen: step.status(ours({ link: { repo: 'app', item: 'SS-040' } }), { backlogs: two }),
        });
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&'));
  assert.deepEqual(result, { byItem: 'needs you', byDecision: 'needs you', decided: 'empty', unread: 'empty', other: 'empty', answeredHere: 'empty', otherFileOpen: 'needs you' });
});

test('the feature workspace reads the backlogs and repaints its step marks when they change', () => {
  const read = (rel) => fs.readFileSync(new URL(`../../src/web/js/${rel}`, import.meta.url), 'utf8');
  assert.match(read('state.js'), /if \(await actions\.openProject\(projectId\)\) actions\.loadBacklogs\(\);/, 'a feature opened straight from its link reads them, without waiting for them');
  assert.match(read('frame.js'), /select\(\(s\) => \[s\.view, s\.backlogs\], \(\) => \{ if \(current\) syncSteps\(\); \}/);
});

// PL-108: a backlog refresh keeps the field being typed in, its caret and its words, and a late older read never
// replaces a newer one or shows Playout's own save as an outside edit.
test('a backlog refresh keeps the note being typed, and an older read never replaces a newer one', { skip }, async (t) => {
  const dir = tempDir(t);
  const linked = new URL('../../src/web/js/decide/linked.js', import.meta.url).href;
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href, '/kits/': new URL('../../kits/', import.meta.url).href };
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><div id="app"></div><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>
        const report = (error) => { document.querySelector('output').textContent = JSON.stringify({ error }); };
        addEventListener('error', (event) => report(event.message));
        addEventListener('unhandledrejection', (event) => report(event.reason.message));
      </script>
      <script type="module">
        import { createLinked } from ${JSON.stringify(linked)};
        const decision = (id, revision, extra = {}) => ({
          id, name: id + '.md', title: 'Weekly first', status: 'Open', open: true, question: 'Weekly or monthly?',
          options: [{ letter: 'A', text: 'Weekly' }, { letter: 'B', text: 'Monthly' }], recommendation: 'A',
          answer: { choice: null }, outcome: 'open', problems: [], revision, authority: 'backlog', writable: true, conflict: null, links: [], ...extra,
        });
        let file = { repo: 'app', id: 'SS-040', title: 'Coach charts', customAnswers: false, decisions: [decision('D-01', 'r1'), decision('D-02', 'q1')] };
        // A read can be held: it answers with the file as it was when asked, when released.
        let hold = false;
        const held = [];
        const deps = {
          item: async () => {
            const copy = structuredClone(file);
            if (!hold) return copy;
            return new Promise((resolve) => held.push(() => resolve(copy)));
          },
          answer: async (p, id, d, body) => {
            file.decisions[0] = decision('D-01', 'r9', { status: 'Decided', open: false, outcome: 'option', writable: false, answer: { choice: body.choice, decided: '2026-12-05', note: body.note ?? null } });
            return { decision: file.decisions[0] };
          },
        };
        const record = { link: { repo: 'app', item: 'SS-040' } };
        const host = document.getElementById('app');
        const key = 'app|SS-040|D-01';
        const L = createLinked({ projectId: () => 'habits', record: () => record, paint: () => host.replaceChildren(L.outline(key, () => {}), L.card(key)), deps });
        const tick = () => new Promise((r) => setTimeout(r, 10));
        const out = {};
        await L.refresh();

        // Typing a note when a backlog event reads the item again (another file changed).
        host.querySelector('.dc-lopt').click();
        let field = host.querySelector('.dc-lnote-field');
        field.focus();
        field.value = 'only coaches';
        field.dispatchEvent(new Event('input', { bubbles: true }));
        field.setSelectionRange(4, 4);
        file.decisions[1] = decision('D-02', 'q2', { title: 'Monthly totals' });
        await L.refresh();
        field = host.querySelector('.dc-lnote-field');
        out.typing = { focused: document.activeElement === field, value: field.value, caret: [field.selectionStart, field.selectionEnd], outline: host.querySelector('.dc-linked').textContent };

        // A word being composed (an input method): the repaint waits for compositionend, then lands.
        field.dispatchEvent(new CompositionEvent('compositionstart', { bubbles: true }));
        file.decisions[1] = decision('D-02', 'q2b', { title: 'Totals while composing' });
        await L.refresh();
        out.composing = { same: host.querySelector('.dc-lnote-field') === field, outline: host.querySelector('.dc-linked').textContent };
        field.dispatchEvent(new CompositionEvent('compositionend', { bubbles: true }));
        await new Promise((r) => setTimeout(r, 300));
        field = host.querySelector('.dc-lnote-field');
        out.composed = { focused: document.activeElement === field, value: field.value, outline: host.querySelector('.dc-linked').textContent };

        // Two reads in flight: the newer answers first, the older last. The newer stays.
        hold = true;
        const older = L.refresh();
        file.decisions[1] = decision('D-02', 'q3', { title: 'Totals by month' });
        const newer = L.refresh();
        hold = false;
        held.pop()();
        await newer;
        held.pop()();
        await older;
        out.order = { outline: host.querySelector('.dc-linked').textContent, card: host.querySelector('.dc-lcard').textContent };

        // A read asked before Playout's own save answers after the save, before the save's own read: the saved file
        // stays, not "changed outside".
        hold = true;
        const before = L.refresh();
        host.querySelector('.dc-lact .btn.pri').click();
        await tick();
        held.shift()();
        await before;
        held.shift()();
        await tick();
        out.save = host.querySelector('.dc-lcard').textContent;
        document.querySelector('output').textContent = JSON.stringify(out);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=1500',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const raw = stdout.match(/<output>([^<]*)<\/output>/)?.[1].replaceAll('&quot;', '"').replaceAll('&amp;', '&');
  const result = JSON.parse(raw);
  assert.equal(result.error, undefined);
  assert.match(result.typing.outline, /Monthly totals/, 'the refresh did land');
  assert.equal(result.typing.focused, true, 'the note keeps focus');
  assert.equal(result.typing.value, 'only coaches', 'and its words');
  assert.deepEqual(result.typing.caret, [4, 4], 'and its caret');
  assert.equal(result.composing.same, true, 'no repaint while a word is composed');
  assert.doesNotMatch(result.composing.outline, /Totals while composing/);
  assert.match(result.composed.outline, /Totals while composing/, 'it lands when the word is finished');
  assert.equal(result.composed.focused, true);
  assert.equal(result.composed.value, 'only coaches');
  assert.match(result.order.outline, /Totals by month/, 'the newer read stays');
  assert.doesNotMatch(result.order.card, /Changed outside Playout/, 'an older read is not an outside edit');
  assert.match(result.save, /Decided 2026-12-05: option A\. Note: only coaches/, 'the saved answer stays');
  assert.doesNotMatch(result.save, /Changed outside Playout/, 'Playout\'s own save is not an outside edit');
});
