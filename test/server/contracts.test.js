import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import * as R from '../../src/core/record.js';
import { main as cliMain, registerCliCommand, unregisterCliCommand } from '../../src/server/cli.js';
import { exportOutputs, registerExportHook, stagesBetween, unregisterExportHook } from '../../src/server/pipeline.js';
import { buildPrompt, registerPromptHook, unregisterPromptHook } from '../../src/server/prompt.js';
import { openContext } from '../../src/server/stage.js';
import {
  addProject, commitTransaction, findRequestReceipt, hashRequestPayload, readAuditLog, readProject, readRecord,
  localDir, recoverTransactions, resolveSafePath, saveRecord,
} from '../../src/server/store.js';
import { tempDir, useHome, write } from './helpers.js';

const habitRecord = () => JSON.parse(fs.readFileSync(new URL('../core/fixtures/habit-record.json', import.meta.url), 'utf8'));

test('commitTransaction writes project files, feature record, audit log, and request receipt atomically and recovers after crash', (t) => {
  useHome(t);
  const dir = tempDir(t);
  addProject(dir, { name: 'Strength' });
  const rec = habitRecord();
  saveRecord(dir, rec, { at: rec.created, by: 'Lane', seat: 'product', op: 'new', args: { id: rec.id } });

  const updated = R.choose(rec, 'history', 'week', { by: 'Lane', seat: 'product', at: '2026-12-04T10:00:00Z' });
  const reqHash = hashRequestPayload({ op: 'accept-with-profile', digest: 'd1' });

  // Simulate crash right after writing staged files and before removing .transaction.json / writing audit log.
  assert.throws(() => commitTransaction(dir, {
    files: [['profile/current.json', JSON.stringify({ digest: 'd1' }) + '\n']],
    featureRecord: { id: rec.id, record: updated.record, logEntry: updated.log },
    audit: { id: 'txn-1', op: 'profile-accept', by: 'Morgan', seat: 'engineering', at: '2026-12-04T10:00:00Z', reason: 'Confirmed assumption', affected: [rec.id], version: 'd1', requestId: 'req-1' },
    request: { scope: `feature:${rec.id}`, requestId: 'req-1', payloadHash: reqHash, op: 'profile-accept', by: 'Morgan', seat: 'engineering', at: '2026-12-04T10:00:00Z', version: 'd1', response: { ok: true } },
    afterFiles: () => { throw new Error('simulated crash'); },
  }), /simulated crash/);

  const pending = path.join(localDir(dir), '.transaction.json');
  assert.ok(fs.existsSync(pending), 'pending transaction exists before recovery, under $PLAYOUT_HOME');
  assert.ok(!fs.existsSync(path.join(dir, '.playout', '.transaction.json')), 'nothing about the write in progress is in the repository');

  // Next read recovers cleanly without duplicating log or audit entries.
  const recovered = readRecord(dir, rec.id);
  assert.equal(recovered.choices.history.option, 'week');
  assert.ok(!fs.existsSync(pending));
  assert.equal(JSON.parse(fs.readFileSync(path.join(dir, '.playout', 'profile', 'current.json'), 'utf8')).digest, 'd1');

  // Calling recoverTransactions again is a no-op.
  recoverTransactions(dir);
  const audit = readAuditLog(dir);
  assert.equal(audit.filter((e) => e.id === 'txn-1').length, 1);
  assert.equal(audit[0].reason, 'Confirmed assumption');
  assert.deepEqual(audit[0].affected, [rec.id]);

  const receipt = findRequestReceipt(dir, `feature:${rec.id}`, 'req-1');
  assert.equal(receipt.payloadHash, reqHash);
  assert.deepEqual(receipt.response, { ok: true });
});

test('a transaction an older Playout left in .playout/ is replayed once and only that leftover is removed', (t) => {
  useHome(t);
  const dir = tempDir(t);
  addProject(dir, { name: 'Strength' });
  write(dir, { '.playout/notes.txt': 'kept\n' });
  const leftover = path.join(dir, '.playout', '.transaction.json');
  fs.writeFileSync(leftover, JSON.stringify({ id: 'old-1', files: [['profile/current.json', '{"digest":"old"}\n']], audit: { id: 'old-1', op: 'profile-accept', at: '2026-12-04T10:00:00Z' } }));
  recoverTransactions(dir);
  assert.ok(!fs.existsSync(leftover));
  assert.equal(fs.readFileSync(path.join(dir, '.playout', 'profile', 'current.json'), 'utf8'), '{"digest":"old"}\n');
  assert.equal(fs.readFileSync(path.join(dir, '.playout', 'notes.txt'), 'utf8'), 'kept\n');
  recoverTransactions(dir);
  assert.equal(readAuditLog(dir).filter((e) => e.id === 'old-1').length, 1);
});

test('resolveSafePath rejects traversal, symlinks escaping root, executable imports, and oversized files', (t) => {
  const root = tempDir(t);
  const outside = tempDir(t);
  write(root, {
    'docs/ok.json': '{"ok":true}',
    'scripts/evil.js': 'console.log(1)',
    'big.txt': 'x'.repeat(2048),
  });
  write(outside, { 'secret.txt': 'top-secret' });

  const ok = resolveSafePath(root, 'docs/ok.json', { maxBytes: 1024, allowedExtensions: ['.json'] });
  assert.equal(path.basename(ok), 'ok.json');

  for (const badPath of ['../outside/secret.txt', 'docs/../../secret.txt', '/etc/passwd', 'C:\\Windows\\win.ini', 'docs\\ok.json', '']) {
    assert.throws(() => resolveSafePath(root, badPath), (err) => err.status === 400, badPath);
  }
  assert.throws(() => resolveSafePath(root, 'scripts/evil.js'), (err) => err.status === 400);
  assert.throws(() => resolveSafePath(root, 'big.txt', { maxBytes: 1024 }), (err) => err.status === 413);
  assert.throws(() => resolveSafePath(root, 'docs/ok.json', { allowedExtensions: ['.md'] }), (err) => err.status === 400);

  // Symlink escaping root (skip gracefully only if OS denies symlink creation without privileges).
  const linkPath = path.join(root, 'docs', 'escape.txt');
  let linked = false;
  try {
    fs.symlinkSync(path.join(outside, 'secret.txt'), linkPath);
    linked = true;
  } catch {
    // Windows without Developer Mode may forbid symlinks; lexical checks above still enforce boundaries.
  }
  if (linked) {
    assert.throws(() => resolveSafePath(root, 'docs/escape.txt'), (err) => err.status === 400);
  }
});

test('prompt, export, pipeline, and CLI registration seams work without editing Wave 1 files', async (t) => {
  useHome(t);
  const dir = tempDir(t);
  addProject(dir, { name: 'Strength' });
  const rec = habitRecord();
  saveRecord(dir, rec, { at: rec.created, by: 'Lane', seat: 'product', op: 'new', args: { id: rec.id } });

  // Prompt hook seam.
  registerPromptHook('research', 'test-profile', () => ({ title: 'Project profile', value: { digest: 'prof-1' } }));
  registerExportHook('test-mapped', ({ out, writeFileAtomic }) => {
    writeFileAtomic(path.join(out, 'mapped.json'), '{"mapped":true}\n');
  });
  registerCliCommand('profile', {
    usage: 'profile scan <dir> --out <file>',
    options: { format: { type: 'string' } },
    run: (args, values) => ({ ok: true, data: { sub: args[0], format: values.format ?? 'json' }, lines: [`ran ${args[0]}`] }),
  });

  try {
    const project = readProject(dir);
    const built = await buildPrompt('research', { project, record: rec });
    assert.match(built.prompt, /## Project profile/);
    assert.match(built.prompt, /prof-1/);

    const ctx = openContext(dir, rec.id);
    const out = await exportOutputs(ctx, { pictures: false });
    assert.equal(JSON.parse(fs.readFileSync(path.join(out, 'mapped.json'), 'utf8')).mapped, true);

    // stagesBetween respects effectiveSteps for screenless skipWhen.
    const systemOnly = structuredClone(rec);
    systemOnly.stage.decisions.decisions = systemOnly.stage.decisions.decisions.filter((d) => d.kind === 'system');
    systemOnly.stage.decisions.settled = [];
    const skipSettings = { ...project.settings, playbook: { ...project.settings.playbook, skipWhen: [{ step: 'layout', when: 'screenless' }] } };
    assert.ok(!stagesBetween(skipSettings, 'ground', 'plan', systemOnly).includes('layout'));
    assert.ok(stagesBetween(skipSettings, 'ground', 'plan').includes('layout'));

    // CLI registered command runs cleanly.
    const outChunks = [];
    const origWrite = process.stdout.write;
    process.stdout.write = (chunk) => { outChunks.push(String(chunk)); return true; };
    try {
      const code = await cliMain(['profile', 'scan', '--format', 'bundle', '--json']);
      assert.equal(code, 0);
      assert.deepEqual(JSON.parse(outChunks.join('')), { sub: 'scan', format: 'bundle' });
    } finally {
      process.stdout.write = origWrite;
    }
  } finally {
    unregisterPromptHook('research', 'test-profile');
    unregisterExportHook('test-mapped');
    unregisterCliCommand('profile');
  }
});
