import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { fileURLToPath } from 'node:url';

import { ENVELOPE_KIND, applyProfileCorrection, validatePortableEnvelope } from '../../src/core/profile.js';
import { main as cliMain, registerCliCommand, unregisterCliCommand } from '../../src/server/cli.js';
import { MCP_CLI_COMMAND, PROFILE_CLI_COMMAND } from '../../src/server/profile-http.js';
import { createProfileMcpHandler } from '../../src/server/profile-mcp.js';
import { collectRepositoryProfile } from '../../src/server/profile-scan.js';
import { commitProfileRevision } from '../../src/server/profile-store.js';
import { addProject, readProject } from '../../src/server/store.js';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

function tempProject(t, name = 'MCP App') {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-mcp-test-'));
  const home = path.join(base, 'home');
  const dir = path.join(base, 'proj');
  fs.mkdirSync(home, { recursive: true });
  fs.mkdirSync(path.join(dir, 'Sources'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'project.yml'), 'name: McpApp\ndeploymentTarget:\n  iOS: "17.0"\n');
  fs.writeFileSync(path.join(dir, 'Sources', 'Charts.swift'), 'import SwiftUI\nstruct WeeklyChart: View { var body: some View { Text("ok") } }\n');
  execFileSync('git', ['init', '-q'], { cwd: dir });
  execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: dir });
  execFileSync('git', ['config', 'user.name', 'Test'], { cwd: dir });
  execFileSync('git', ['add', '.'], { cwd: dir });
  execFileSync('git', ['commit', '-q', '-m', 'init'], { cwd: dir });

  const prevHome = process.env.PLAYOUT_HOME;
  process.env.PLAYOUT_HOME = home;
  t.after(() => {
    if (prevHome === undefined) delete process.env.PLAYOUT_HOME;
    else process.env.PLAYOUT_HOME = prevHome;
    fs.rmSync(base, { recursive: true, force: true });
  });

  const project = addProject(dir, { name, kit: 'swiftui', targets: ['iphone'] });
  const collected = collectRepositoryProfile(project, { by: 'Morgan' });
  const rev1 = commitProfileRevision(dir, collected, { baseDigest: null, who: { by: 'Morgan', seat: 'engineering' }, reason: 'Initial scan' }).profile;
  const corrected = applyProfileCorrection(rev1, {
    section: 'catalog',
    id: 'weeklychart',
    patch: { limits: 'Supports compact and regular widths.' },
    by: 'Morgan',
    reason: 'Updated chart limits',
  });
  const rev2 = commitProfileRevision(dir, corrected, { baseDigest: rev1.digest, who: { by: 'Morgan', seat: 'engineering' }, reason: 'Updated chart limits' }).profile;
  return { base, home, dir, rev1, rev2 };
}

test('clean stdio MCP client lists and reads current and pinned profile/catalog pairs, denies unknown URIs and tools', async (t) => {
  const { home, dir, rev1, rev2 } = tempProject(t);

  // Spawn a real child Node process running runProfileMcpStdio over clean stdio (newline-delimited JSON-RPC).
  const script = `
    import { runProfileMcpStdio } from ${JSON.stringify(new URL('../../src/server/profile-mcp.js', import.meta.url).href)};
    await runProfileMcpStdio(process.argv[1]);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, dir], {
    cwd: REPO_ROOT,
    env: { ...process.env, PLAYOUT_HOME: home },
    stdio: ['pipe', 'pipe', 'pipe'],
  });
  t.after(() => { try { child.kill(); } catch { /* already exited */ } });

  let buf = '';
  const pending = new Map();
  child.stdout.setEncoding('utf8');
  child.stdout.on('data', (chunk) => {
    buf += chunk;
    for (;;) {
      const idx = buf.indexOf('\n');
      if (idx === -1) break;
      const line = buf.slice(0, idx).trim();
      buf = buf.slice(idx + 1);
      if (!line) continue;
      const msg = JSON.parse(line);
      const resolve = pending.get(msg.id);
      if (resolve) { pending.delete(msg.id); resolve(msg); }
    }
  });

  const rpc = (id, method, params) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`RPC timeout for ${method}`)), 5000);
    pending.set(id, (msg) => { clearTimeout(timer); resolve(msg); });
    child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`);
  });

  const init = await rpc(1, 'initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test-client', version: '1.0' } });
  assert.equal(init.result.serverInfo.name, 'playout-profile');
  assert.ok(init.result.capabilities.resources);
  child.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' })}\n`);

  // resources/list returns current + both pinned revisions and their catalogs
  const list = await rpc(2, 'resources/list', {});
  const uris = list.result.resources.map((r) => r.uri);
  assert.ok(uris.includes('playout://profile/current'));
  assert.ok(uris.includes('playout://profile/current/catalog'));
  assert.ok(uris.includes(`playout://profile/${rev1.digest}`));
  assert.ok(uris.includes(`playout://profile/${rev1.digest}/catalog`));
  assert.ok(uris.includes(`playout://profile/${rev2.digest}`));
  assert.ok(uris.includes(`playout://profile/${rev2.digest}/catalog`));

  // resources/read current returns rev2 (current)
  const curMd = await rpc(3, 'resources/read', { uri: 'playout://profile/current' });
  assert.equal(curMd.result.contents[0].mimeType, 'text/markdown');
  assert.ok(curMd.result.contents[0].text.includes(rev2.digest));

  const curCat = await rpc(4, 'resources/read', { uri: 'playout://profile/current/catalog' });
  assert.equal(curCat.result.contents[0].mimeType, 'application/json');
  const parsedCat = JSON.parse(curCat.result.contents[0].text);
  assert.equal(parsedCat.digest, rev2.digest);

  // resources/read pinned rev1 returns exact rev1 pair
  const pinMd = await rpc(5, 'resources/read', { uri: `playout://profile/${rev1.digest}` });
  assert.ok(pinMd.result.contents[0].text.includes(rev1.digest));
  const pinCat = await rpc(6, 'resources/read', { uri: `playout://profile/${rev1.digest}/catalog` });
  assert.equal(JSON.parse(pinCat.result.contents[0].text).digest, rev1.digest);

  // Unknown URIs, traversal, and file:// URIs are denied
  for (const [id, uri] of [
    [7, 'file:///etc/passwd'],
    [8, 'playout://profile/../../playout.json'],
    [9, 'playout://profile/deadbeefdeadbeefdeadbeef'],
    [10, 'playout://other/resource'],
  ]) {
    const res = await rpc(id, 'resources/read', { uri });
    assert.ok(res.error, `expected error for ${uri}`);
  }

  // No filesystem browser or command tools
  const tools = await rpc(11, 'tools/list', {});
  assert.deepEqual(tools.result.tools, []);
  const callTool = await rpc(12, 'tools/call', { name: 'exec', arguments: {} });
  assert.ok(callTool.error);

  child.stdin.end();
});

test('MCP server handles Content-Length framed stdio and serves only the selected project', async (t) => {
  const { dir, rev2 } = tempProject(t, 'Selected App');
  const handler = createProfileMcpHandler(dir);
  const res = handler.handleMessage({ jsonrpc: '2.0', id: 1, method: 'resources/read', params: { uri: `playout://profile/${rev2.digest}` } });
  assert.ok(res.result.contents[0].text.includes('Selected App'));

  // Test Content-Length framing over real child process
  const script = `
    import { runProfileMcpStdio } from ${JSON.stringify(new URL('../../src/server/profile-mcp.js', import.meta.url).href)};
    await runProfileMcpStdio(process.argv[1]);
  `;
  const child = spawn(process.execPath, ['--input-type=module', '-e', script, dir], { stdio: ['pipe', 'pipe', 'pipe'] });
  t.after(() => { try { child.kill(); } catch { /* ignore */ } });

  const body = JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping' });
  child.stdin.write(`Content-Length: ${Buffer.byteLength(body, 'utf8')}\r\n\r\n${body}`);
  child.stdin.end();

  const out = await new Promise((resolve) => {
    let text = '';
    child.stdout.setEncoding('utf8');
    child.stdout.on('data', (c) => { text += c; });
    child.stdout.on('end', () => resolve(text));
  });
  assert.match(out, /^Content-Length: \d+\r\n\r\n\{"jsonrpc":"2\.0","id":1,"result":\{\}\}$/);
});

test('CLI `playout profile scan <project> --out profile.json` emits portable JSON and strips commits on dirty files', async (t) => {
  const { base, dir } = tempProject(t, 'CLI Scan App');
  // Make a dirty edit to project.yml so it cannot earn a commit citation!
  fs.appendFileSync(path.join(dir, 'project.yml'), '\n# dirty edit\n');

  registerCliCommand('profile', PROFILE_CLI_COMMAND);
  registerCliCommand('mcp', MCP_CLI_COMMAND);
  t.after(() => {
    unregisterCliCommand('profile');
    unregisterCliCommand('mcp');
  });

  const outPath = path.join(base, 'exported-profile.json');
  const exitCode = await cliMain(['profile', 'scan', dir, '--out', outPath, '--by', 'Morgan']);
  assert.equal(exitCode, 0);

  const envelope = JSON.parse(fs.readFileSync(outPath, 'utf8'));
  assert.equal(envelope.kind, ENVELOPE_KIND);
  assert.equal(validatePortableEnvelope(envelope).ok, true);
  assert.equal(envelope.evidenceMeta.dirty, true);
  assert.equal(envelope.evidenceMeta.commit, null);

  const iosLine = envelope.stack.find((s) => s.id === 'platform-ios');
  assert.equal(iosLine.evidence.file, 'project.yml');
  assert.equal(iosLine.evidence.commit, null, 'dirty file must not earn a commit citation');
  assert.equal(iosLine.evidence.dirty, true);

  // Clean file (Charts.swift) still earns its commit citation
  const chartEntry = envelope.catalog.find((c) => c.id === 'weeklychart');
  assert.ok(chartEntry.evidence.commit, 'unmodified committed file should keep its commit SHA');
  assert.ok(!JSON.stringify(envelope).includes(dir), 'portable envelope must never include absolute paths');
  assert.ok(!JSON.stringify(envelope).includes('var body: some View'), 'portable envelope must never include source bodies');
});
