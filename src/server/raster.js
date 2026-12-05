// HTML → PNG with a headless Chrome run from the command line. No packages.

import { execFile } from 'node:child_process';
import { existsSync, readdirSync } from 'node:fs';
import { mkdir, mkdtemp, open, rename, copyFile, rm, stat, writeFile } from 'node:fs/promises';
import { availableParallelism, homedir, loadavg, tmpdir } from 'node:os';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const WIN = process.platform === 'win32';

function newestFirst(names) {
  return [...names].sort((a, b) => b.localeCompare(a, undefined, { numeric: true }));
}

// chrome-headless-shell as T3 installs it: ~/.t3/tools/chrome-headless-shell/<platform>/<version>/…
function findShell(dir, depth = 0) {
  let entries;
  try { entries = readdirSync(dir, { withFileTypes: true }); } catch { return null; }
  const name = WIN ? 'chrome-headless-shell.exe' : 'chrome-headless-shell';
  if (entries.some(e => e.name === name && !e.isDirectory())) return path.join(dir, name);
  if (depth >= 4) return null;
  for (const sub of newestFirst(entries.filter(e => e.isDirectory()).map(e => e.name))) {
    const found = findShell(path.join(dir, sub), depth + 1);
    if (found) return found;
  }
  return null;
}

function standardPlaces(env, home) {
  if (WIN) {
    const roots = [env.PROGRAMFILES, env['PROGRAMFILES(X86)'], env.LOCALAPPDATA].filter(Boolean);
    return ['Google\\Chrome\\Application\\chrome.exe', 'Microsoft\\Edge\\Application\\msedge.exe', 'Chromium\\Application\\chrome.exe']
      .flatMap(app => roots.map(root => path.join(root, app)));
  }
  if (process.platform === 'darwin') {
    return ['Google Chrome', 'Microsoft Edge', 'Chromium']
      .flatMap(app => ['/Applications', path.join(home, 'Applications')].map(root => `${root}/${app}.app/Contents/MacOS/${app}`));
  }
  return [];
}

/** The browser used for screenshots. Throws, saying what to do, when there is none. */
export function findBrowser({ env = process.env, home = homedir() } = {}) {
  if (env.PLAYOUT_CHROME) {
    if (existsSync(env.PLAYOUT_CHROME)) return env.PLAYOUT_CHROME;
    throw new Error(`PLAYOUT_CHROME points to "${env.PLAYOUT_CHROME}", which does not exist.`);
  }
  const shell = findShell(path.join(home, '.t3', 'tools', 'chrome-headless-shell'));
  if (shell) return shell;
  const found = standardPlaces(env, home).find(p => existsSync(p));
  if (found) return found;
  throw new Error('No browser found for screenshots. Install Google Chrome, Microsoft Edge or Chromium, or set PLAYOUT_CHROME to the path of a Chrome executable.');
}

/** Width and height of a PNG, read from its header. */
export async function pngSize(file) {
  const handle = await open(file, 'r');
  try {
    const head = Buffer.alloc(24);
    const { bytesRead } = await handle.read(head, 0, 24, 0);
    if (bytesRead < 24 || head.readUInt32BE(0) !== 0x89504e47 || head.toString('ascii', 12, 16) !== 'IHDR') {
      throw new Error(`Not a PNG file: ${file}`);
    }
    return { width: head.readUInt32BE(16), height: head.readUInt32BE(20) };
  } finally {
    await handle.close();
  }
}

// How many times its time limit a browser may take: the load over this machine's cores, from 1 to 4. A busy Mac runs
// a browser slowly, not wrongly (PL-122). The busier of the last one and five minutes counts, as the last minute's load
// lags behind a sudden rise. Windows reports no load, so its limits stay as given.
function busy() {
  const [one, five] = loadavg();
  return Math.min(4, Math.max(1, Math.max(one, five) / availableParallelism()));
}

// On a busy Mac a browser now and then never finishes while the next one takes seconds (PL-122): one that runs out of
// time is tried once more, in a profile of its own.
async function run(browser, args, timeoutMs) {
  try {
    return await runOnce(browser, args, timeoutMs);
  } catch (error) {
    if (!error.timedOut) throw error;
    return runOnce(browser, args.map((arg) => (arg.startsWith('--user-data-dir=') ? `${arg}-again` : arg)), timeoutMs);
  }
}

function runOnce(browser, args, timeoutMs) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let timer;
    const child = execFile(browser, args, { windowsHide: true, maxBuffer: 8 * 1024 * 1024 }, (error, stdout, stderr) => {
      clearTimeout(timer);
      if (error) {
        const why = error.killed ? `timed out after ${Date.now() - started} ms` : String(stderr || error.message).trim().split('\n').slice(-5).join('\n');
        reject(Object.assign(new Error(`Screenshot failed with ${browser}: ${why}`), { timedOut: error.killed }));
      } else resolve(stdout);
    });
    // Killed outright at the limit, worked out again as the load changes: a browser told to stop politely can stall
    // while it shuts down, and this would wait for it with no end.
    const watch = () => {
      const left = timeoutMs * busy() - (Date.now() - started);
      if (left > 0) timer = setTimeout(watch, left);
      else child.kill('SIGKILL');
    };
    watch();
  });
}

/** Returns the DOM of a local fixture after its inline measurement script has run. */
export async function measureHtml(html) {
  const browser = findBrowser();
  const work = await mkdtemp(path.join(tmpdir(), 'playout-measure-'));
  try {
    const page = path.join(work, 'page.html');
    await writeFile(page, html, 'utf8');
    return await run(browser, [
      '--headless', '--dump-dom', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
      '--disable-extensions', '--disable-background-networking', '--host-resolver-rules=MAP * ~NOTFOUND',
      '--virtual-time-budget=1000', `--user-data-dir=${path.join(work, 'profile')}`, pathToFileURL(page).href,
    ], 25000);
  } finally {
    await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}

// Some desktop browsers return before the file is on disk.
async function waitForFile(file, ms) {
  const until = Date.now() + ms;
  let last = -1;
  while (Date.now() < until) {
    try {
      const { size } = await stat(file);
      if (size > 0 && size === last) return true;
      last = size;
    } catch { /* not written yet */ }
    await new Promise(r => setTimeout(r, 100));
  }
  return false;
}

/**
 * Draws an HTML string (a document or a fragment) into a PNG of width × height CSS pixels,
 * times scale. Nothing is fetched from the network.
 * @returns {Promise<{ file: string, width: number, height: number, browser: string }>} size in image pixels
 */
export async function htmlToPng(html, { width, height, out, scale = 1, timeoutMs = 60000 } = {}) {
  if (!(width > 0) || !(height > 0)) throw new Error('htmlToPng needs a positive width and height.');
  if (!out) throw new Error('htmlToPng needs an output path.');
  const browser = findBrowser();
  const target = path.resolve(out);
  await mkdir(path.dirname(target), { recursive: true });
  const work = await mkdtemp(path.join(tmpdir(), 'playout-png-'));
  try {
    const page = path.join(work, 'page.html');
    const shot = path.join(work, 'shot.png');
    const doc = /<html[\s>]/i.test(html) ? html : `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;background:#fff}</style></head><body>${html}</body></html>`;
    await writeFile(page, doc, 'utf8');
    await run(browser, [
      '--headless',
      `--screenshot=${shot}`,
      `--window-size=${Math.ceil(width)},${Math.ceil(height)}`,
      `--force-device-scale-factor=${scale}`,
      `--user-data-dir=${path.join(work, 'profile')}`,
      '--hide-scrollbars',
      '--disable-gpu',
      '--no-first-run',
      '--no-default-browser-check',
      '--disable-extensions',
      '--disable-background-networking',
      '--host-resolver-rules=MAP * ~NOTFOUND',
      '--default-background-color=FFFFFFFF',
      '--virtual-time-budget=2000',
      pathToFileURL(page).href,
    ], timeoutMs);
    if (!await waitForFile(shot, 10000)) throw new Error(`Screenshot failed with ${browser}: no image was written.`);
    try { await rename(shot, target); } catch { await copyFile(shot, target); }
    return { file: target, ...await pngSize(target), browser };
  } finally {
    // Windows can hold the profile open for a moment after the browser exits.
    await rm(work, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }).catch(() => {});
  }
}
