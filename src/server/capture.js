// Captures the person's current screens from their running web app (PL-196), with their go-ahead: the address they
// gave, the states a capture plan names, one PNG per state. It drives the Chrome-family browser Playout already uses for
// screenshots (raster.js findBrowser) over the DevTools protocol, headless, in a throwaway profile, so nothing is
// installed and none of the person's browser sessions are used. Only the browser it started is stopped.
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

import { findBrowser } from './raster.js';
import { writeOwnFile } from './refactor-run.js';

const START_MS = 15_000;
const LOAD_MS = 12_000;
const SETTLE_MS = 600;
const CALL_MS = 20_000; // one DevTools call: a page that hangs (a script in a loop) never holds the capture longer
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The address as the capture may open it: http or https only. Null otherwise. */
export function appAddress(value) {
  try {
    const url = new URL(String(value ?? '').trim());
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch { return null; }
}

async function devtoolsPort(profile, child) {
  const file = path.join(profile, 'DevToolsActivePort');
  const until = Date.now() + START_MS;
  while (Date.now() < until) {
    if (child.exitCode !== null) throw new Error('The browser closed before the capture could start.');
    try {
      const [port] = fs.readFileSync(file, 'utf8').split(/\r?\n/);
      if (Number(port) > 0) return Number(port);
    } catch { /* not yet */ }
    await sleep(100);
  }
  throw new Error('The browser did not start in time.');
}

/** A DevTools connection to the browser's first page. */
async function connect(port) {
  const list = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  const page = list.find((t) => t.type === 'page');
  if (!page) throw new Error('The browser opened no page.');
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = () => reject(new Error('Could not reach the browser.')); });
  let next = 1;
  let closed = null;
  const waiting = new Map();
  const listeners = new Set();
  // The browser gone (Stop ended it, or it crashed): every call still waiting ends now instead of never.
  ws.onclose = () => {
    closed = new Error('The browser closed.');
    for (const { reject } of waiting.values()) reject(closed);
    waiting.clear();
  };
  ws.onmessage = (event) => {
    const msg = JSON.parse(String(event.data));
    if (msg.id && waiting.has(msg.id)) {
      const { resolve, reject } = waiting.get(msg.id);
      waiting.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message)); else resolve(msg.result);
    } else if (msg.method) for (const fn of listeners) fn(msg);
  };
  const send = (method, params = {}) => new Promise((resolve, reject) => {
    if (closed) return reject(closed);
    const id = next++;
    const timer = setTimeout(() => { waiting.delete(id); reject(new Error(`the page did not answer (${method})`)); }, CALL_MS);
    const settle = (fn) => (value) => { clearTimeout(timer); fn(value); };
    waiting.set(id, { resolve: settle(resolve), reject: settle(reject) });
    ws.send(JSON.stringify({ id, method, params }));
  });
  const on = (method, fn) => listeners.add((msg) => { if (msg.method === method) fn(msg.params); });
  const once = (method, ms) => new Promise((resolve) => {
    const timer = setTimeout(() => { listeners.delete(fn); resolve(false); }, ms);
    const fn = (msg) => { if (msg.method === method) { clearTimeout(timer); listeners.delete(fn); resolve(true); } };
    listeners.add(fn);
  });
  return { send, once, on, close: () => ws.close() };
}

/** Browser.close over the browser's own DevTools connection. */
async function closeBrowser(port) {
  const { webSocketDebuggerUrl } = await (await fetch(`http://127.0.0.1:${port}/json/version`, { signal: AbortSignal.timeout(3000) })).json();
  const ws = new WebSocket(webSocketDebuggerUrl);
  await new Promise((resolve, reject) => { ws.onopen = resolve; ws.onerror = reject; setTimeout(() => reject(new Error('no answer')), 3000); });
  ws.send(JSON.stringify({ id: 1, method: 'Browser.close' }));
}

/** Removes the throwaway profile; on Windows a helper process may still hold a file a moment longer, so it tries again later. */
function removeProfile(profile, tries = 6) {
  try { fs.rmSync(profile, { recursive: true, force: true, maxRetries: 3, retryDelay: 200 }); } catch {
    if (tries > 1) setTimeout(() => removeProfile(profile, tries - 1), 2000).unref();
  }
}

// Runs in the page: the visible element a target names, by CSS selector or by its text or label.
const FIND = `(target) => {
  const visible = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  try { const el = [...document.querySelectorAll(target)].find(visible); if (el) return el; } catch {}
  const want = target.trim().toLowerCase();
  const all = [...document.querySelectorAll('button,a,[role=button],input,textarea,select,label,[onclick],[tabindex]')].filter(visible);
  const said = (el) => (el.innerText || el.value || el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('name') || '').trim().toLowerCase();
  return all.find((el) => said(el) === want) || all.find((el) => said(el).includes(want)) || null;
}`;

async function act(page, action) {
  if (action.do === 'wait') return sleep(Math.min(Number(action.text) || 500, 3000));
  if (action.do === 'press') {
    for (const type of ['keyDown', 'keyUp']) await page.send('Input.dispatchKeyEvent', { type, key: action.text || 'Enter', code: action.text || 'Enter', windowsVirtualKeyCode: 13 });
    return sleep(SETTLE_MS);
  }
  const body = action.do === 'click'
    ? `el.scrollIntoView({ block: 'center' }); el.click();`
    : `el.focus(); const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(el), 'value')?.set; if (setter) setter.call(el, text); else el.value = text;
       el.dispatchEvent(new Event('input', { bubbles: true })); el.dispatchEvent(new Event('change', { bubbles: true }));`;
  const expression = `(() => { const text = ${JSON.stringify(action.text ?? '')}; const el = (${FIND})(${JSON.stringify(action.target ?? '')}); if (!el) return false; ${body} return true; })()`;
  const { result } = await page.send('Runtime.evaluate', { expression, returnByValue: true });
  if (!result?.value) throw new Error(`could not find "${action.target}"`);
  await sleep(SETTLE_MS);
}

/**
 * Opens `base` and captures each state of `plan` in order, in one page, so a later state starts where the one before
 * left it. A state with a `path` opens it first. Returns one entry per state: { id, title, file } or { id, title, error }.
 * @param {{ base: URL|string, plan: { viewport: { w: number, h: number }, states: object[] }, outDir: string,
 *   onState?: (state: object, i: number) => void, signal?: AbortSignal }} options
 */
export async function captureApp({ base, plan, outDir, onState, signal, browser }) {
  const start = appAddress(base);
  if (!start) throw new Error('The app address must start with http:// or https://.');
  const exe = browser ?? findBrowser();
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'playout-capture-'));
  const child = spawn(exe, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${profile}`, '--no-first-run',
    '--no-default-browser-check', '--disable-gpu', '--disable-extensions', '--hide-scrollbars', '--mute-audio', 'about:blank'], { stdio: 'ignore', windowsHide: true });
  child.on('error', () => {}); // a browser that cannot start ends the capture below, through devtoolsPort
  const stop = () => { if (child.exitCode === null) child.kill(); };
  signal?.addEventListener('abort', stop, { once: true });
  let page = null;
  let port = null;
  const shots = [];
  try {
    port = await devtoolsPort(profile, child);
    page = await connect(port);
    const { w, h } = plan.viewport;
    await page.send('Page.enable');
    // The capture stays on the app's own address: the page's own navigations elsewhere (a link, a redirect, a script)
    // are refused before they are sent, so no other site is opened, shown, clicked or typed into.
    const { frameTree } = await page.send('Page.getFrameTree');
    const left = [];
    page.on('Fetch.requestPaused', ({ requestId, request, frameId }) => {
      let origin = null;
      try { origin = new URL(request.url).origin; } catch { /* not a web address */ }
      if (frameId === frameTree.frame.id && origin !== start.origin) {
        left.push(origin && origin !== 'null' ? origin : request.url.slice(0, 60));
        page.send('Fetch.failRequest', { requestId, errorReason: 'BlockedByClient' }).catch(() => {});
      } else page.send('Fetch.continueRequest', { requestId }).catch(() => {});
    });
    await page.send('Fetch.enable', { patterns: [{ urlPattern: '*', resourceType: 'Document', requestStage: 'Request' }] });
    const onApp = async () => {
      const { result } = await page.send('Runtime.evaluate', { expression: 'location.origin', returnByValue: true });
      if (result?.value !== start.origin) throw new Error(`left the app's address${left.length ? ` for ${left.at(-1)}` : ''}`);
    };
    await page.send('Emulation.setDeviceMetricsOverride', { width: Math.round(w), height: Math.round(h), deviceScaleFactor: w < 700 ? 2 : 1, mobile: w < 700 });
    const go = async (url) => {
      const loaded = page.once('Page.loadEventFired', LOAD_MS);
      await page.send('Page.navigate', { url });
      await loaded;
      await sleep(SETTLE_MS);
    };
    await go(start.href);
    fs.mkdirSync(outDir, { recursive: true });
    for (const [i, state] of plan.states.entries()) {
      if (signal?.aborted) break;
      onState?.(state, i);
      left.length = 0;
      try {
        if (state.path) {
          const url = new URL(state.path, start);
          if (url.origin !== start.origin) throw new Error('stays on the app\'s own address');
          await go(url.href);
        }
        for (const action of state.actions ?? []) { await onApp(); await act(page, action); }
        await onApp();
        // A page that shows nothing (a script that did not load, a blank route) is a miss, not a screen to compare.
        const { result: shows } = await page.send('Runtime.evaluate', { returnByValue: true, expression: '(document.body?.innerText ?? "").trim().length + document.querySelectorAll("img,svg,canvas,video").length' });
        if (!shows?.value) throw new Error('the page showed nothing');
        const { data } = await page.send('Page.captureScreenshot', { format: 'png' });
        const file = path.join(outDir, `yours-${state.id}.png`);
        writeOwnFile(file, Buffer.from(data, 'base64'));
        shots.push({ id: state.id, title: state.title, file });
      } catch (error) {
        shots.push({ id: state.id, title: state.title, error: error.message });
        // Off the app (or on the error page of a refused address): the next state starts from the app again.
        if (!signal?.aborted && /app's address/.test(error.message)) await go(start.href).catch(() => {});
      }
    }
    return shots;
  } finally {
    page?.close();
    // The browser is asked to close, so its helper processes end with it; only if it does not is the one it started stopped.
    const exited = new Promise((resolve) => { if (child.exitCode !== null || child.pid === undefined) return resolve(true); child.once('exit', () => resolve(true)); setTimeout(() => resolve(false), 5000); });
    if (port) await closeBrowser(port).catch(() => {});
    if (!(await exited)) { stop(); await new Promise((resolve) => setTimeout(resolve, 500)); }
    removeProfile(profile);
  }
}
