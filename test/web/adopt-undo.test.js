// PL-056: "Undo all" asks first, and Cancel sends nothing; after Undo, a recovery commit is named on the page.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const source = fs.readFileSync(new URL('../../src/web/js/views/adopt.js', import.meta.url), 'utf8');

test('Undo all opens a confirm, and only its Undo all button sends the undo', () => {
  assert.match(source, /onclick: \(e\) => undoAll\(e\.currentTarget\) \}, icon\('replay'\), 'Undo all'\)/, 'the button asks, it does not undo');
  const body = /async function undoAll\(button\) \{([\s\S]*?)\n  \}/.exec(source)?.[1] ?? '';
  assert.match(body, /await dialog\(\{\s*title: 'Put every folder back as it was\?'/);
  assert.match(body, /Files Playout created are removed/);
  assert.match(body, /actions: \[\{ label: 'Cancel' \}, \{ label: 'Undo all', primary: true, on: \(\) => true \}\]/);
  const ask = body.indexOf('await dialog(');
  const stop = body.indexOf("if (sure !== true) return;");
  const undo = body.indexOf("send('undo'");
  assert.ok(ask >= 0 && stop > ask && undo > stop, 'Cancel, Escape or a tap outside (null) returns before anything is sent');
  assert.equal(source.match(/send\('undo'/g).length, 1, 'no other way sends the undo');
});

test('after Undo, the page says the recovery commit is still in Git and how to drop it', () => {
  assert.match(source, /const notes = recoveryCommitNote\(undoneCommits\(d\.rounds\)\);/, 'every round the Undo reversed, not only the last');
  const card = /function undoneCard\(notes, kept\) \{([\s\S]*?)\n  \}/.exec(source)?.[1] ?? '';
  for (const said of ['n.words', 'Playout runs no Git command for this.', 'If it is still the latest commit there', 'cmd(n.latest)', 'If commits came after it', 'cmd(n.later)']) assert.ok(card.includes(said), said);
});

test('after Undo, a file Undo kept is named on the page with why, not only counted in a passing message', () => {
  assert.match(source, /const kept = undoneKept\(d\.rounds\);/);
  assert.match(source, /if \(notes\.length \|\| kept\.length\) parts\.push\(undoneCard\(notes, kept\)\);/);
  const card = /function undoneCard\(notes, kept\) \{([\s\S]*?)\n  \}/.exec(source)?.[1] ?? '';
  assert.match(card, /kept\.map\(\(k\) => h\('li', h\('code', k\.rel\), ` in "\$\{k\.label\}": \$\{k\.why\}`\)\)/);
});
