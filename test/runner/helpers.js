// Shared helpers for the runner tests. Not a test file.
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));

export const fakePath = (name) => path.join(here, 'fakes', name);

/** An "installation" that runs a fake agent with this Node. */
export const fakeInstall = (name, extra = {}) => ({
  command: { file: process.execPath, prefixArgs: [fakePath(name)] },
  ...extra,
});

/** A temp directory removed when the test ends. */
export function tempDir(t, label = 'runner') {
  const dir = fs.realpathSync.native(fs.mkdtempSync(path.join(os.tmpdir(), `playout-test-${label}-`)));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 100 }));
  return dir;
}

export function isAlive(pid) {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export async function waitUntil(check, ms = 5000) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (check()) return true;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  return check();
}
