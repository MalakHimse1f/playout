import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';

import { findOnPath, resolveCommand, runProcess } from '../../src/server/runner/lib/proc.js';
import { redact } from '../../src/server/runner/lib/redact.js';
import { isInside } from '../../src/server/runner/lib/paths.js';
import { tempDir } from './helpers.js';

const win = process.platform === 'win32';
const echoScript = 'process.stdout.write(JSON.stringify(process.argv.slice(2)))';
const hostile = ['a b', 'x&echo INJECTED', '%PATH%', '"q"', 'p|q', '^caret', 'trail\\', '(a)!b'];

async function echoArgs(command, args) {
  let out = '';
  const done = await runProcess({ command, args, cwd: process.cwd(), onLine: (line) => (out += line) });
  assert.equal(done.code, 0, done.stderr);
  return JSON.parse(out);
}

test('redact removes every line that carries a secret', () => {
  const text = [
    'ok line, input_tokens: 5',
    'url https://x.invalid/mcp?token=abc',
    'Authorization: Bearer abc',
    'OPENAI_API_KEY=abc',
    '"refresh_token": "abc"',
    'last line',
  ].join('\n');
  const clean = redact(text);
  assert.ok(!clean.includes('abc'), clean);
  assert.ok(clean.includes('ok line, input_tokens: 5'));
  assert.ok(clean.includes('last line'));
});

test('findOnPath finds an executable by name and returns null for a missing one', (t) => {
  const dir = tempDir(t);
  const file = path.join(dir, win ? 'tool.cmd' : 'tool');
  fs.writeFileSync(file, win ? '@echo off\r\n' : '#!/bin/sh\n', { mode: 0o755 });
  if (win) fs.writeFileSync(path.join(dir, 'tool'), '#!/bin/sh\n'); // npm also writes a shell script
  assert.equal(findOnPath('tool', { PATH: dir })?.toLowerCase(), file.toLowerCase());
  assert.equal(findOnPath('absent-tool', { PATH: dir }), null);
});

test('an npm .cmd shim for a script runs without cmd.exe and keeps hostile arguments intact', { skip: !win }, async (t) => {
  const dir = tempDir(t);
  fs.mkdirSync(path.join(dir, 'node_modules', 'pkg'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'pkg', 'cli.js'), echoScript);
  fs.writeFileSync(
    path.join(dir, 'tool.cmd'),
    '@ECHO off\r\nendLocal & goto #_undefined_# 2>NUL || title %COMSPEC% & "%_prog%"  "%dp0%\\node_modules\\pkg\\cli.js" %*\r\n',
  );
  const command = resolveCommand('tool', { PATH: dir });
  assert.equal(command.viaCmd, undefined);
  assert.deepEqual(await echoArgs(command, hostile), hostile);
});

test('an npm .cmd shim for an executable resolves to that executable', { skip: !win }, (t) => {
  const dir = tempDir(t);
  fs.mkdirSync(path.join(dir, 'node_modules', 'pkg'), { recursive: true });
  fs.writeFileSync(path.join(dir, 'node_modules', 'pkg', 'tool.exe'), '');
  fs.writeFileSync(path.join(dir, 'tool.cmd'), '@ECHO off\r\n"%dp0%\\node_modules\\pkg\\tool.exe"   %*\r\n');
  const command = resolveCommand('tool', { PATH: dir });
  assert.equal(command.file, path.join(dir, 'node_modules', 'pkg', 'tool.exe'));
  assert.deepEqual(command.prefixArgs, []);
});

test('any other batch file goes through cmd.exe with arguments escaped, never injected', { skip: !win }, async (t) => {
  const dir = tempDir(t, 'dir with space & amp');
  fs.writeFileSync(path.join(dir, 'echo.js'), echoScript);
  fs.writeFileSync(path.join(dir, 'tool.cmd'), `@echo off\r\n"${process.execPath}" "%~dp0echo.js" %*\r\n`);
  const command = resolveCommand('tool', { PATH: dir });
  assert.equal(command.viaCmd, true);
  assert.deepEqual(await echoArgs(command, hostile), hostile);
  const bad = await runProcess({ command, args: ['line\nbreak'], cwd: dir });
  assert.match(bad.spawnError, /cannot be passed/);
});

test('runProcess reports a missing executable instead of throwing', async () => {
  const done = await runProcess({ command: { file: path.resolve('no-such-binary'), prefixArgs: [] }, args: [], cwd: process.cwd() });
  assert.ok(done.spawnError);
});

test('isInside accepts only paths under a root, including files that do not exist yet', (t) => {
  const dir = tempDir(t);
  const root = path.join(dir, 'root');
  fs.mkdirSync(root);
  assert.equal(isInside('new/file.txt', [root], root), true);
  assert.equal(isInside(root, [root], root), true);
  assert.equal(isInside('../sibling.txt', [root], root), false);
  assert.equal(isInside(path.join(dir, 'root-twin', 'x'), [root], root), false);
  assert.equal(isInside('~/secret', [root], root), false);
  assert.equal(isInside('', [root], root), false);
  const link = path.join(root, 'out-link');
  fs.symlinkSync(dir, link, win ? 'junction' : 'dir');
  assert.equal(isInside(path.join(link, 'sibling.txt'), [root], root), false);
});
