// Runs one of the project's own commands: its build, its tests, its screenshots.
import { spawn } from 'node:child_process';

import { killTree, whenDone } from './runner/lib/proc.js';
import { redact } from './runner/lib/redact.js';

export const CHECK_TIMEOUT_MS = 20 * 60_000;
const OUTPUT_LINES = 60;
const LINE_CHARS = 2000;

/** Runs a shell command and keeps its exit code, time and last lines. Kills the whole tree on timeout. */
export function runCommand(command, { cwd, timeoutMs, signal, env }) {
  const started = Date.now();
  return new Promise((resolve) => {
    const kept = [];
    let timedOut = false;
    const child = spawn(command, { cwd, env: env && { ...process.env, ...env }, shell: true, detached: process.platform !== 'win32', windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] });
    const flushers = [child.stdout, child.stderr].map((stream) => {
      let rest = '';
      const keep = (line) => {
        kept.push(line.replace(/\r$/, '').slice(0, LINE_CHARS));
        if (kept.length > OUTPUT_LINES) kept.shift();
      };
      stream.setEncoding('utf8');
      stream.on('data', (chunk) => {
        const lines = (rest + chunk).split('\n');
        rest = lines.pop().slice(-LINE_CHARS);
        lines.forEach(keep);
      });
      return () => rest && keep(rest);
    });
    const stop = () => void killTree(child);
    const timer = setTimeout(() => {
      timedOut = true;
      stop();
    }, timeoutMs);
    signal?.addEventListener('abort', stop, { once: true });
    const finish = (code) => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', stop);
      flushers.forEach((flush) => flush());
      if (timedOut) kept.push(`stopped after ${timeoutMs} ms`);
      resolve({ cmd: command, ok: code === 0 && !timedOut, code, ms: Date.now() - started, timed_out: timedOut, output: redact(kept.join('\n')) });
    };
    child.on('error', (error) => {
      kept.push(error.message);
      if (!child.pid) finish(null);
    });
    whenDone(child, finish);
  });
}
