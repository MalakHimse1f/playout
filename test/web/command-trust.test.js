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

test('the dialog starts on "Not now", so trusting takes a deliberate press, and shows each command as it runs', () => {
  const trust = fs.readFileSync(new URL('../../src/web/js/trust.js', import.meta.url), 'utf8');
  assert.match(trust, /actions: \[\n\s+\{ label: 'Not now', focus: true \},/);
  const ui = fs.readFileSync(new URL('../../src/web/js/ui.js', import.meta.url), 'utf8');
  const dialog = /export function dialog\(\{[^)]*\}\) \{([\s\S]*?)\n\}/.exec(ui)?.[1] ?? '';
  assert.match(dialog, /h\(`button\.btn\$\{action\.primary \? '\.pri' : ''\}`, \{ type: 'button', attrs: \{ autofocus: action\.focus \? '' : null \}, onclick/, 'an action can ask for the first focus');
  assert.match(dialog, /box\.querySelector\('\[autofocus\], input, textarea, select'\) \?\? buttons\.at\(-1\)/, 'which the dialog gives it');
  // The page shows what hides or reorders text, written out; the trust request sends the exact text.
  // An agent settings row (PL-316) shows its file; the key it sends names its content and repository (PL-327).
  assert.match(trust, /h\('dd', h\('code', visibleCommand\(file \?\? command\)\)\)/);
  assert.match(trust, /api\.trustCommands\(project, commands\.map\(\(c\) => c\.command\)\)/);
  assert.equal(commandLabel('checks.folders.\u202Eipa.test'), 'Tests in <U+202E>ipa');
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
