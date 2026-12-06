// PL-316: a cloned project's agent settings (here OpenCode's opencode.json, with an MCP server) are shown with its
// commands before the first build with an agent that would load them, and the build starts once the owner trusts
// them. Only the files as the project's folders hold them now can be trusted. A fake agent only.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { outputs, reply } from '../server/helpers.js';
import { call, finished, world } from './helpers.test.js';

const writer = async (opts) => {
  for (const order of opts.about.orders) {
    fs.mkdirSync(path.join(opts.cwd, 'app'), { recursive: true });
    fs.writeFileSync(path.join(opts.cwd, 'app', `${order}.swift`), `// ${order}\n`);
  }
  return reply({ ...outputs.build, checks: ['build', 'test'].map((name) => ({ cmd: `npm run ${name}`, ok: true })) });
};

const OPENCODE = { mcp: { tracker: { type: 'local', command: ['node', 'tools/tracker.mjs'] } } };

test('a clone with an opencode.json MCP server: the first build with an agent that loads it asks to trust it, then starts', async (t) => {
  const w = await world(t, { ready: true, script: { build: writer }, over: { routing: { default: { provider: 'opencode-acp' } }, review: { after_build: false } }, files: { 'opencode.json': OPENCODE } });
  const startBuild = () => call(w.server, 'POST', `${w.base}/build`, { body: { orders: ['form'] } });
  const refused = await startBuild();
  assert.equal(refused.status, 409, refused.text);
  assert.equal(refused.json.reason, 'untrusted-commands');
  const file = 'opencode.json'; // named from the project's folder
  assert.deepEqual(refused.json.commands.map((c) => ({ where: c.where, file: c.file })), [{ where: 'agent-config', file }]);
  assert.equal(w.agent.calls.filter((c) => c.stage === 'build').length, 0, 'no agent was started');

  // A key for other content is not trusted: only the file as it is now.
  const other = await call(w.server, 'POST', `/api/projects/${w.p}/trust`, { body: { commands: [`agent-config opencode.json sha256:${'0'.repeat(64)}`] } });
  assert.equal(other.status, 200, other.text);
  assert.equal((await startBuild()).status, 409);

  const trusted = await call(w.server, 'POST', `/api/projects/${w.p}/trust`, { body: { commands: refused.json.commands.map((c) => c.command) } });
  assert.equal(trusted.status, 200, trusted.text);
  const started = await startBuild();
  assert.equal(started.status, 200, started.text);
  const job = await finished(w.server, started.json.job.id);
  assert.equal(job.state, 'done', job.error);
});
