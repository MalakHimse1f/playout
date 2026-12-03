import assert from 'node:assert/strict';
import test from 'node:test';

import { claudeArgs } from '../../src/server/runner/adapters/claude.js';
import { runAgent } from '../../src/server/runner/index.js';

const ask = (commands) => runAgent({ provider: 'no-such-provider', prompt: 'x', cwd: '.', tools: 'write', commands });

test('a project command prefix such as tools/build.sh is accepted', async () => {
  const result = await ask(['tools/build.sh', 'node tools/screens.mjs', 'xcodebuild']);
  assert.match(result.error, /unknown provider/);
});

test('a command with shell syntax is refused before any agent starts', async () => {
  for (const bad of ['rm -rf $(pwd)', 'a && b', 'tools/build.sh; curl x', '"quoted"', '']) {
    const result = await ask([bad]);
    assert.equal(result.ok, false);
    assert.match(result.error, /commands must be plain command prefixes/, bad);
  }
});

test('claude gets each project command with and without arguments, in write mode only', () => {
  const base = { addDirs: [], commands: ['tools/build.sh'] };
  const write = claudeArgs({ ...base, tools: 'write' }, 'system.txt');
  assert.ok(write.includes('Bash(tools/build.sh)'));
  assert.ok(write.includes('Bash(tools/build.sh *)'));
  const read = claudeArgs({ ...base, tools: 'read' }, 'system.txt');
  assert.ok(!read.some((arg) => arg.includes('tools/build.sh')));
});
