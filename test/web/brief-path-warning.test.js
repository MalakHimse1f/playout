// PL-061: a full Mac path typed into a brief is warned about before it is saved; the words are kept as written.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

import { machinePathsIn } from '../../src/core/folders.js';

test('the machine-path detector finds full paths in a person\'s words, and not a route or a relative path', () => {
  assert.deepEqual(machinePathsIn('Read the notes in /Users/lane/Projects/app/NOTES.md first.'), ['/Users/lane/Projects/app/NOTES.md']);
  assert.deepEqual(machinePathsIn('Copy (/Volumes/Work/shots) and "C:\\work\\app"'), ['/Volumes/Work/shots', 'C:\\work\\app']);
  assert.deepEqual(machinePathsIn('Call GET /api/items, then open src/app.js and ./docs/x.md.'), []);
});

test('the brief box warns before Start when the brief names a full path, and sends the words unchanged', () => {
  const source = fs.readFileSync(new URL('../../src/web/js/views/project.js', import.meta.url), 'utf8');
  assert.match(source, /import \{ machinePathsIn \} from '\/core\/folders\.js';/);
  const box = /function newFeatureBox\([\s\S]*?\n\}\n/.exec(source)?.[0] ?? '';
  assert.match(box, /h\('p\.bl-warn-box\.pj-path-warn'/, 'the app\'s inline warning');
  assert.match(box, /machinePathsIn\(ta\.value\)/);
  assert.match(box, /ta\.addEventListener\('input', \(\) => \{[^\n]*paintPaths\(\)/, 'shown while typing, before Start');
  assert.match(box, /const brief = ta\.value\.trim\(\);/, 'the brief is not rewritten');
  assert.match(box, /\n    ta,\n    pathWarn,\n/, 'right under the brief');
});
