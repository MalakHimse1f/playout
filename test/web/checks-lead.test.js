// PL-149: the Checks intro in Settings says which commands build agents may run and that setup is Playout's alone,
// and every build that hands an agent commands (a feature build, a backlog build) routes through commandsFor,
// which never offers a setup command, so the intro stays true.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

import { commandsFor } from '../../src/server/build.js';
import { makeFeature, tempDir } from '../server/helpers.js';

const core = new URL('../../src/core/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6) : spec, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

globalThis.document ??= { addEventListener() {}, removeEventListener() {}, querySelector: () => null };
globalThis.addEventListener ??= () => {};
const { CHECKS_LEAD } = await import('../../src/web/js/settings/checks.js');

test('the Checks intro says setup runs before the agent and agents cannot run it', () => {
  assert.match(CHECKS_LEAD, /Setup runs before the agent starts, and agents cannot run it\./);
  assert.match(CHECKS_LEAD, /Build agents may run the build, test and screenshot commands/);
  assert.doesNotMatch(CHECKS_LEAD, /offered to build agents/, 'not every command is offered to agents');
});

test('a build agent is never offered a setup command, in the first folder or another', async (t) => {
  const api = tempDir(t, 'playout-api-');
  const over = {
    folders: [{ label: 'app', path: '.' }, { label: 'API', path: api }],
    checks: { build: 'npm run build', test: 'npm test', setup: 'npm ci', allow: ['swift'], folders: { API: { test: 'node test.mjs', setup: 'npm install' } } },
  };
  const { ctx } = await makeFeature(t, { over });
  const offered = commandsFor(ctx, 'build');
  assert.deepEqual(offered, ['npm run build', 'npm test', 'node test.mjs', 'swift']);
  assert.ok(!offered.includes('npm ci') && !offered.includes('npm install'));
});
