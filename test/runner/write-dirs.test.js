// A build agent may change the project's other folders besides its working directory, and nothing else.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

import { permissionAllowed } from '../../src/server/runner/adapters/acp-policy.js';
import { claudeArgs, editRule } from '../../src/server/runner/adapters/claude.js';
import { codexArgs } from '../../src/server/runner/adapters/codex.js';
import { execute } from '../../src/server/runner/lib/execute.js';

const temp = (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-wd-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
};

test('claude gets each other folder as a directory it may edit, in the form its rules match', () => {
  assert.equal(editRule('C:\\code\\api'), 'Edit(//c/code/api/**)');
  assert.equal(editRule('/home/sam/api/'), 'Edit(//home/sam/api/**)');
  const write = claudeArgs({ tools: 'write', addDirs: ['C:\\shots'], writeDirs: ['C:\\code\\api'], commands: [] }, 'system.txt');
  assert.deepEqual(write.filter((a, i) => write[i - 1] === '--add-dir'), ['C:\\shots', 'C:\\code\\api']);
  assert.ok(write.includes('Edit(//c/code/api/**)'));
  assert.ok(!write.some((a) => a.includes('//c/shots')), 'a folder added for reading stays read-only');
  const readOnly = claudeArgs({ tools: 'read', addDirs: [], writeDirs: ['C:\\code\\api'], commands: [] }, 'system.txt');
  assert.ok(!readOnly.some((a) => a.includes('code\\api') || a.includes('code/api')), 'only a run that writes gets them');
});

test('codex makes each other folder writable only in a run that writes', () => {
  const write = codexArgs({ tools: 'write', cwd: 'C:\\code\\app', addDirs: [], writeDirs: ['C:\\code\\api'] }, null, 'win32');
  assert.deepEqual(write.filter((a, i) => write[i - 1] === '--add-dir'), ['C:\\code\\api']);
  const read = codexArgs({ tools: 'read', cwd: 'C:\\code\\app', addDirs: ['C:\\shots'], writeDirs: ['C:\\code\\api'] }, null, 'win32');
  assert.ok(!read.includes('--add-dir'));
});

test('an ACP agent may edit and run commands in its working directory and the other folders, nowhere else', () => {
  const cwd = path.resolve('/work/app');
  const api = path.resolve('/work/api');
  const where = { cwd, readRoots: [cwd, api], writeRoots: [cwd, api] };
  const edit = (file) => ({ kind: 'edit', locations: [{ path: file }] });
  assert.equal(permissionAllowed('write', edit(path.join(api, 'x.js')), where), true);
  assert.equal(permissionAllowed('write', edit(path.join(cwd, 'x.js')), where), true);
  assert.equal(permissionAllowed('write', edit(path.resolve('/work/other/x.js')), where), false);
  assert.equal(permissionAllowed('write', edit(path.join(api, 'x.js')), { cwd, readRoots: [cwd, api] }), false, 'without write roots only cwd');
  assert.equal(permissionAllowed('read', edit(path.join(api, 'x.js')), where), false);
});

test('folders to change are checked like any other and dropped from a run that does not write', async (t) => {
  const cwd = temp(t);
  const api = temp(t);
  let seen;
  const adapter = async (opts) => { seen = opts; return { ok: true, text: 'ok' }; };
  await execute(adapter, { prompt: 'x', tools: 'write', cwd, writeDirs: [api] });
  assert.deepEqual(seen.writeDirs, [path.resolve(api)]);
  await execute(adapter, { prompt: 'x', tools: 'read', cwd, writeDirs: [api] });
  assert.deepEqual(seen.writeDirs, []);
  const missing = await execute(adapter, { prompt: 'x', tools: 'write', cwd, writeDirs: [path.join(api, 'nope')] });
  assert.match(missing.error, /writeDirs entry is not a directory/);
});
