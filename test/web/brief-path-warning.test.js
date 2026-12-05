// PL-061, PL-114: a full Mac path in a person's own words (a brief, an answer, a comment, a note) is warned about while
// it is written, by one shared warning; the words are kept as written.
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

import { machinePathsIn } from '../../src/core/folders.js';
import { findBrowser } from '../../src/server/raster.js';
import { tempDir, write } from '../server/helpers.js';

test('the machine-path detector finds full paths in a person\'s words, and not a route or a relative path', () => {
  assert.deepEqual(machinePathsIn('Read the notes in /Users/lane/Projects/app/NOTES.md first.'), ['/Users/lane/Projects/app/NOTES.md']);
  assert.deepEqual(machinePathsIn('Copy (/Volumes/Work/shots) and "C:\\work\\app"'), ['/Volumes/Work/shots', 'C:\\work\\app']);
  assert.deepEqual(machinePathsIn('Call GET /api/items, then GET /users/42, open src/app.js and ./docs/x.md, a/b test it in ~5 min.'), []);
});

test('a path is named whole: a home folder, folders with spaces, without the sentence\'s last period', () => {
  assert.deepEqual(machinePathsIn('~/Documents/app'), ['~/Documents/app']);
  assert.deepEqual(machinePathsIn('Look in /Users/lane/My Projects/app.'), ['/Users/lane/My Projects/app']);
  assert.deepEqual(machinePathsIn('Keep ~/Library/Application Support/Code and ~lane/notes.'), ['~/Library/Application Support/Code', '~lane/notes']);
  assert.deepEqual(machinePathsIn('It is in /Users/lane/app. Then build it.'), ['/Users/lane/app']);
  assert.deepEqual(machinePathsIn('It is in /Users/lane/app and then src/x'), ['/Users/lane/app']);
  assert.deepEqual(machinePathsIn('The /Users/lane/app I made, and /Users/lane/Item Index/x'), ['/Users/lane/app', '/Users/lane/Item Index/x']);
});

test('the words warning knows the spellings the check-command detector knows', () => {
  assert.deepEqual(machinePathsIn('Open file:///Users/lane/x.html or \\\\server\\share\\My Docs\\a'), ['file:///Users/lane/x.html', '\\\\server\\share\\My Docs\\a']);
  assert.deepEqual(machinePathsIn('$USERPROFILE\\x, $env:UserProfile, %LOCALAPPDATA%\\Playout, %appdata%, ${HOME}/x and $HOME.'),
    ['$USERPROFILE\\x', '$env:UserProfile', '%LOCALAPPDATA%\\Playout', '%appdata%', '${HOME}/x', '$HOME']);
  const migrate = fs.readFileSync(new URL('../../src/server/migrate.js', import.meta.url), 'utf8');
  assert.match(migrate, /import \{[^}]*\bHOME_VAR\b[^}]*\bSHARE\b[^}]*\} from '\.\.\/core\/folders\.js';/, 'one source for both');
  assert.match(migrate, /\$\{SHARE\}/);
  assert.match(migrate, /\$\{HOME_VAR\}/);
});

test('every own-words field shows the shared warning, and a brief is sent as written', () => {
  const read = (file) => fs.readFileSync(new URL(`../../src/web/js/${file}`, import.meta.url), 'utf8');
  const fields = {
    'views/project.js': 'pathWarning(ta)', // the New feature brief
    'steps/brief.js': 'pathWarning(brief)', // the variant brief
    'decide/own.js': 'pathWarning(field)', // an answer in own words
    'steps/decide.js': 'pathWarning(field)', // the note that goes with a choice
    'decide/linked.js': 'pathWarning(field)', // a backlog decision's own answer and note
    'decide/threads.js': ['pathWarning(text)', 'pathWarning(ta)'], // a comment; an answer to the agent's question
    'comments/pins.js': 'pathWarning(text)', // a pinned comment
    'layout/threads.js': 'pathWarning(text)', // a comment on a slice decision
    'layout/asks.js': 'pathWarning(text)', // a spec note
    'reply.js': 'pathWarning(ta)', // every reply to a comment
    'settings/kit-threads.js': 'pathWarning(area)', // a comment on a kit part
    'settings/kit-review.js': ['pathWarning(area)', 'pathWarning(field)'], // and the review note on a kit revision
  };
  for (const [file, uses] of Object.entries(fields)) {
    const source = read(file);
    assert.match(source, /import \{ pathWarning \} from '\.\.?\/path-warn\.js';/, file);
    for (const use of [uses].flat()) assert.ok(source.includes(use), `${file}: ${use}`);
  }
  assert.doesNotMatch(read('views/project.js'), /machinePathsIn|ta\.value\.trim\(\);/, 'no copy of the warning, no trimmed brief');
  assert.match(read('views/project.js'), /\n    ta,\n    pathWarn,\n/, 'right under the brief');
  assert.match(read('views/project.js'), /const brief = ta\.value;/);
  assert.match(read('steps/brief.js'), /brief: brief\.value,/, 'the variant brief is not trimmed');
});

test('comments, replies, answers and notes are sent as written; spaces only are still refused', async () => {
  const read = (file) => fs.readFileSync(new URL(`../../src/web/js/${file}`, import.meta.url), 'utf8');
  for (const file of ['comments/pins.js', 'reply.js', 'decide/threads.js', 'layout/threads.js', 'layout/asks.js']) {
    const source = read(file);
    assert.doesNotMatch(source, /text: (?:text|ta)\.value\.trim\(\)|askDraft\([^)]*\.trim\(\)\)|const text = ta\.value\.trim\(\)|\.trim\(\) === note\.text/, file);
    assert.match(source, /!(?:text|ta)\.value\.trim\(\)|\(ta\.value\.trim\(\)\)|!text\.trim\(\)/, `${file}: the blank check stays`);
  }
  const R = await import('../../src/core/record.js');
  const N = await import('../../src/core/layout-notes.js');
  const { outputs } = await import('../server/helpers.js');
  const who = { by: 'Lane', seat: 'product', at: '2026-12-05T10:00:00Z' };
  const words = '  See ~/Documents/app\n';
  const record = JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url)));
  const commented = R.comment(record, { on: { kind: 'decision', ref: record.stage.decisions.decisions[0].id }, kind: 'question', text: words }, who).record;
  assert.equal(commented.comments.at(-1).text, words);
  assert.equal(R.reply(commented, commented.comments.at(-1).id, words, who).record.comments.at(-1).replies.at(-1).text, words);
  const noted = N.addNote({ id: 'f', updated: null, stage: { layout: structuredClone(outputs.layout) }, comments: [] }, { on: { kind: 'screen', ref: 'habit-form' }, text: 'x' }, who).record;
  assert.equal(N.editNote(noted, noted.notes[0].id, words, who).record.notes[0].text, words);
  assert.throws(() => N.editNote(noted, noted.notes[0].id, ' \n ', who), /empty/);
});

let browser;
let skip;
try { browser = findBrowser(); } catch (error) { skip = error.message; }

test('the warning names the path whole and follows the words however they change', { skip }, async (t) => {
  const dir = tempDir(t);
  const imports = { '/core/': new URL('../../src/core/', import.meta.url).href };
  const helper = new URL('../../src/web/js/path-warn.js', import.meta.url).href;
  write(dir, {
    'page.html': `<!doctype html><meta charset="utf-8"><output>Waiting</output>
      <script type="importmap">${JSON.stringify({ imports })}</script>
      <script>addEventListener('error', (e) => { document.querySelector('output').textContent = JSON.stringify({ error: e.message }); });</script>
      <script type="module">
        import { pathWarning } from ${JSON.stringify(helper)};
        const field = document.createElement('textarea');
        field.value = 'Start in ~/Documents/app';
        const warn = pathWarning(field);
        document.body.append(field, warn);
        const seen = () => (warn.hidden ? null : [...warn.querySelectorAll('code')].map((c) => c.textContent));
        const out = { restored: seen() };
        field.value = 'See /Users/lane/My Projects/app.';
        out.set = seen();
        out.kept = field.value;
        field.value = '';
        out.cleared = seen();
        field.setRangeText('/Volumes/Work Drive/shots and ~/x');
        field.dispatchEvent(new Event('input'));
        out.typed = seen();
        const code = warn.querySelector('code');
        field.setRangeText(' more words', field.value.length, field.value.length);
        field.dispatchEvent(new Event('input'));
        out.sameNode = warn.querySelector('code') === code;
        out.described = field.getAttribute('aria-describedby') === warn.id && Boolean(warn.id);
        document.querySelector('output').textContent = JSON.stringify(out);
      </script>`,
  });
  const { stdout } = await promisify(execFile)(browser, [
    '--headless', '--dump-dom', '--allow-file-access-from-files', '--disable-gpu',
    '--disable-background-networking', '--no-first-run', '--virtual-time-budget=2000',
    `--user-data-dir=${path.join(dir, 'browser')}`, pathToFileURL(path.join(dir, 'page.html')).href,
  ], { timeout: 30_000 });
  const result = JSON.parse(stdout.match(/<output>([^<]*)<\/output>/)?.[1]);
  assert.deepEqual(result, {
    restored: ['~/Documents/app'],
    set: ['/Users/lane/My Projects/app'],
    kept: 'See /Users/lane/My Projects/app.',
    cleared: null,
    typed: ['/Volumes/Work Drive/shots', '~/x'],
    sameNode: true,
    described: true,
  });
});
