// PL-148: a build or review refused because the project's commands are not trusted on this computer shows them to
// the owner, named as Settings names them, and starts once the owner trusts them.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

globalThis.document ??= { addEventListener() {}, removeEventListener() {}, querySelector: () => null };
globalThis.addEventListener ??= () => {};
const { commandLabel } = await import('../../src/web/js/trust.js');

test('each command is named as the Checks settings name it', () => {
  assert.equal(commandLabel('checks.setup'), 'Setup');
  assert.equal(commandLabel('checks.build'), 'Build');
  assert.equal(commandLabel('checks.test'), 'Tests');
  assert.equal(commandLabel('checks.screens'), 'Screenshots');
  assert.equal(commandLabel('checks.allow'), 'Agents may run');
  assert.equal(commandLabel('checks.folders.API.test'), 'Tests in API');
  assert.equal(commandLabel('checks.folders.web.app.setup'), 'Setup in web.app');
});

test('every build and review the app starts asks to trust untrusted commands, once, then starts again', () => {
  const source = fs.readFileSync(new URL('../../src/web/js/backlog/follow.js', import.meta.url), 'utf8');
  const start = /export async function startJob\(call, asked = false\) \{([\s\S]*?)\n\}/.exec(source)?.[1] ?? '';
  assert.match(start, /if \(!asked && error instanceof ApiError && error\.body\?\.reason === 'untrusted-commands'\) \{\n\s+if \(await askTrust\(error\.body\)\) return startJob\(call, true\);/);
  // Every place that starts a build or review goes through startJob.
  for (const file of ['activity.js', 'backlog/live.js', 'backlog/verdicts.js', 'steps/spec.js']) {
    const text = fs.readFileSync(new URL(`../../src/web/js/${file}`, import.meta.url), 'utf8');
    for (const line of text.split('\n').filter((l) => /api\.(build|review)\(/.test(l))) assert.match(line, /startJob\(\(\) => api\.(build|review)\(/, `${file}: ${line.trim()}`);
  }
});
