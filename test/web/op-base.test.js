// Every edit the desktop makes to a feature names the revision of record.json it was based on (docs/REPOSITORY-FORMAT.md
// section 6), so an edit made since by an agent or by hand is never written over: the Decide choice, the devices
// picker and every other operation go through applyOp or applyOpHere. Only a change that applies to any version
// (a reply to a comment) says base: null.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

const read = (rel) => fs.readFileSync(new URL(`../../src/web/js/${rel}`, import.meta.url), 'utf8');
const body = (source, name) => new RegExp(`\\n  async ${name}\\(([\\s\\S]*?)\\n  \\},`).exec(source)?.[1] ?? '';

test('applyOp and applyOpHere send the revision on screen, and a stale refusal reads the feature again', () => {
  const state = read('state.js');
  for (const name of ['applyOp', 'applyOpHere', 'measureLayout']) {
    assert.match(body(state, name), /api\.op\([^)]*\{ base: state\.feature\?\.revision \}\)/, name);
  }
  assert.match(body(state, 'applyOp'), /staleReply\(error\) && scope\.current\(\)\) await actions\.refreshFeature\(\)/);
  assert.match(body(state, 'applyOp'), /staleChoice\(error\)/, 'what is chosen now is said beside the choice not saved');
  // No feature edit is sent without a base, other than through these.
  const calls = ['state.js', 'steps/decide.js', 'targets/picker.js', 'settings/profile.js', 'reply.js']
    .flatMap((rel) => [...read(rel).matchAll(/api\.op\(([^;]*?)\);/g)].map((m) => `${rel}: ${m[1]}`));
  for (const call of calls) assert.match(call, /base/, call);
  assert.match(read('steps/decide.js'), /actions\.applyOp(?:Here)?\('choose'/);
  assert.match(read('targets/picker.js'), /actions\.applyOp\('setTargets'/);
  const nulls = ['reply.js', 'steps/decide.js', 'targets/picker.js', 'capabilities.js'].filter((rel) => /base: null/.test(read(rel)));
  assert.deepEqual(nulls, ['reply.js']);
});
