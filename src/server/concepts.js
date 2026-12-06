// The concepts canvas's reads (PL-182): what concept autopilot (PL-181) wrote under
// .playout/features/<id>/autopilot/, read-only. The folder's shape is in work/PL-182/item.md.
//
//   GET /api/projects/:p/features/:f/concepts                      run state, assumptions, research, each concept
//   GET /api/projects/:p/features/:f/concepts/:n/screens/:screen   one screen's HTML, for a sandboxed iframe
//   POST /api/projects/:p/features/:f/concepts/:n/app              Make a demo (PL-185): a job that writes app/index.html
//   GET /api/projects/:p/features/:f/concepts/:n/app               the demo, for a sandboxed iframe
//
// A screen is agent-written HTML. It is served with a CSP sandbox in an opaque origin, with no network, and only
// Playout's own picker script runs (by its hash): the screen's scripts never run, and nothing in it reaches the page
// or the API. The picker only posts which data-el was clicked to the parent, and outlines what the parent asks.
// The demo is a real app, so its own scripts run, still in an opaque origin with no network (APP_POLICY).
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { conceptOf } from '../core/concept.js';
import { registerHttpPackage } from './http.js';
import { autopilotDir } from './autopilot.js';
import { APP_FILE, appTarget, runConceptApp } from './concept-app.js';
import { machineFolders } from './mask.js';

const N = /^[1-9]\d?$/;
const SCREEN = /^[a-z0-9][a-z0-9-]*$/i;
const FILE = /^screens\/[a-z0-9][a-z0-9-]*\.html$/i;

const str = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
/** `file` when, with symlinks followed, it is really inside `base`; else null. */
export function inside(base, file) {
  try {
    const real = fs.realpathSync(file);
    return real.startsWith(fs.realpathSync(base) + path.sep) ? real : null;
  } catch { return null; }
}
const readText = (base, file) => { const real = inside(base, file); try { return real && fs.readFileSync(real, 'utf8'); } catch { return null; } };
const readJson = (base, file) => { try { return JSON.parse(readText(base, file)); } catch { return null; } };


/** The screen file a concept names, kept inside its screens/ folder. Null when the screen is not listed. */
function screenFile(conceptDir, concept, screenId) {
  const entry = (Array.isArray(concept?.screens) ? concept.screens : []).find((s) => s?.id === screenId);
  if (!entry) return null;
  const file = FILE.test(entry.file ?? '') ? entry.file : `screens/${screenId}.html`;
  return path.join(conceptDir, file);
}

/** When the concept's demo was last written (to reload it after a rebuild), or null when it has none. */
function appVersion(folder) {
  const real = inside(folder, path.join(folder, APP_FILE));
  try { return real ? String(Math.trunc(fs.statSync(real).mtimeMs)) : null; } catch { return null; }
}

/**
 * PL-202: the change that Undo puts back on a concept, from its previous/ folder: { job, change, at } as
 * previous/change.json names it ({ job: null } for a previous/ kept before it was written), or null when there is
 * nothing to undo. The one answer to "can this change still be undone": the canvas's toast, Ask and Undo all read it.
 */
export function lastChange(folder) {
  if (!inside(folder, path.join(folder, 'previous', 'concept.json'))) return null;
  const meta = readJson(folder, path.join(folder, 'previous', 'change.json')) ?? {};
  return { job: typeof meta.job === 'string' ? meta.job : null, change: str(meta.change, 4000), at: str(meta.at, 40) || null };
}

/** One concept's folder, concept.json, drawn screens and spec, as Make a demo reads them; null when it is not there. */
function conceptSource(dir, id, n) {
  if (!N.test(n)) return null;
  const concepts = path.join(autopilotDir(dir, id), 'concepts');
  const folder = path.join(concepts, n);
  if (!inside(concepts, folder)) return null;
  const concept = readJson(folder, path.join(folder, 'concept.json'));
  if (!concept || typeof concept !== 'object') return null;
  const screens = (Array.isArray(concept.screens) ? concept.screens : []).filter((s) => SCREEN.test(s?.id ?? '')).flatMap((s) => {
    const html = readText(folder, screenFile(folder, concept, s.id));
    return html == null ? [] : [{ id: s.id, title: str(s.title, 120) || s.id, html }];
  });
  // root: Make a demo checks for links from the autopilot folder down (appTarget), concepts/ included.
  return { n: Number(n), root: autopilotDir(dir, id), folder, concept: { ...concept, name: str(concept.name, 120) || `Concept ${n}` }, screens, spec: readText(folder, path.join(folder, 'spec.md')) ?? '' };
}

/** Every concepts/<n>/ with a readable concept.json, in number order. */
export function readConcepts(dir, id) {
  const root = path.join(autopilotDir(dir, id), 'concepts');
  let names = [];
  try { names = fs.readdirSync(root).filter((n) => N.test(n)).sort((a, b) => a - b); } catch { /* none yet */ }
  return names.flatMap((n) => {
    const folder = path.join(root, n);
    if (!inside(root, folder)) return [];
    const c = readJson(folder, path.join(folder, 'concept.json'));
    if (!c || typeof c !== 'object') return [];
    const direction = c.direction && typeof c.direction === 'object' ? c.direction : {};
    return [{
      n: Number(n),
      id: str(c.id, 80) || n,
      name: str(c.name, 120) || `Concept ${n}`,
      pitch: str(c.pitch, 400),
      wedge: str(c.wedge, 400),
      direction: { name: str(direction.name, 120), tokens: direction.tokens && typeof direction.tokens === 'object' ? direction.tokens : {} },
      screens: (Array.isArray(c.screens) ? c.screens : []).filter((s) => SCREEN.test(s?.id ?? '')).map((s) => ({ id: s.id, title: str(s.title, 120) || s.id })),
      revision: c.revision ?? null,
      spec: readText(folder, path.join(folder, 'spec.md')) ?? '',
      app: appVersion(folder),
      undo: lastChange(folder),
    }];
  });
}

// Posts the data-el a click lands on to the parent; outlines the element the parent names (hover or selected), and
// marks the elements a change is working on (PL-184) with a dashed outline and a small "working…" tag. On a drawn
// screen a click only picks; in the demo (PL-185) it also does what the app does, and names the screen shown (the
// player's data-po-screen, PL-234), so the spec follows the screen a tap was made on.
const picker = (prevent) => `(()=>{const s=document.createElement('style');s.textContent='[data-el]{cursor:pointer}[data-po-on]{outline:2px solid #2f6fed!important;outline-offset:2px}[data-po-hover]{outline:2px dashed #2f6fed!important;outline-offset:2px}[data-po-work]{outline:2px dashed #666!important;outline-offset:2px}[data-po-work]::after{content:"working…";position:absolute;right:0;top:-18px;font:500 10px/1.4 system-ui,sans-serif;background:#444;color:#fff;padding:1px 5px;border-radius:4px;pointer-events:none;z-index:9}';document.head.append(s);
const mark=(a,id)=>{for(const e of document.querySelectorAll('['+a+']'))e.removeAttribute(a);if(id)for(const e of document.querySelectorAll('[data-el]'))if(e.dataset.el===id){e.setAttribute(a,'');if(a==='data-po-on')e.scrollIntoView({block:'nearest'});}};
addEventListener('click',(e)=>{${prevent ? 'e.preventDefault();' : ''}const t=e.target.closest('[data-el]');parent.postMessage({playout:'pick',el:t?t.dataset.el:null${prevent ? '' : ",screen:document.documentElement.getAttribute('data-po-screen')"}},'*');},true);
addEventListener('message',(e)=>{if(e.source!==parent)return;const d=e.data||{};if(d.playout==='mark')mark(d.hover?'data-po-hover':'data-po-on',typeof d.el==='string'?d.el:null);if(d.playout==='work'){for(const e of document.querySelectorAll('[data-po-work]')){e.removeAttribute('data-po-work');if(e.dataset.poRel)e.style.position='';}const w=Array.isArray(d.els)?d.els:[];for(const e of document.querySelectorAll('[data-el]'))if(w.includes(e.dataset.el)){e.setAttribute('data-po-work','');if(getComputedStyle(e).position==='static'){e.style.position='relative';e.dataset.poRel='1';}}}});})();`;
const PICKER = picker(true);

/**
 * The policy a screen is served under. No allow-same-origin: the screen gets an opaque origin. Scripts are allowed
 * by the picker's hash, not a nonce: markup the screen leaves open (an unclosed tag before ours) could take a nonce
 * for its own script, but no script of the screen's has the picker's exact text.
 */
export const SCREEN_POLICY = `sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'sha256-${crypto.createHash('sha256').update(PICKER).digest('base64')}'; base-uri 'none'; form-action 'none'`;

/**
 * The policy the demo is served under (PL-185). Its own inline scripts and styles run, as an app's must,
 * but in an opaque origin (no allow-same-origin: no Playout cookies, storage or page, and requests it makes carry a
 * null origin) with nothing to load or call (default-src 'none' covers fetch, XHR, WebSocket, frames and workers), no
 * navigating the top page, no popups, and forms that run their handlers but submit nowhere. CSP cannot stop the frame
 * following a link to another page inside itself; appProblems sends a reply with such a link back to the agent.
 */
export const APP_POLICY = "sandbox allow-scripts allow-forms; default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data: blob:; font-src data:; media-src data: blob:; base-uri 'none'; form-action 'none'";

/** The screen's HTML with the picker added at its end; `app` for the demo, whose clicks go through. */
export function withPicker(html, app = false) {
  const script = `<script>${app ? picker(false) : PICKER}</script>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${script}</body>`) : html + script;
}

export const conceptsHttpPackage = {
  name: 'concepts',
  routes: [
    {
      method: 'GET',
      path: '/api/projects/:p/features/:f/concepts',
      action: 'read',
      handler({ params }, { projectDirOf, featureOf }) {
        const dir = projectDirOf(params.p);
        const id = featureOf(dir, params.f);
        const root = autopilotDir(dir, id);
        const run = readJson(root, path.join(root, 'run.json')) ?? {};
        return {
          state: str(run.state, 20) || null,
          assumptions: (Array.isArray(run.assumptions) ? run.assumptions : []).map((a) => ({ question: str(a?.question), answer: str(a?.answer), why: str(a?.why) })),
          research: readText(root, path.join(root, 'research.md')),
          concepts: readConcepts(dir, id),
        };
      },
    },
    {
      method: 'GET',
      path: '/api/projects/:p/features/:f/concepts/:n/screens/:screen',
      action: 'read',
      handler({ params, res }, { projectDirOf, featureOf, missing }) {
        const dir = projectDirOf(params.p);
        const id = featureOf(dir, params.f);
        if (!N.test(params.n) || !SCREEN.test(params.screen)) throw missing('There is no such screen.');
        const concepts = path.join(autopilotDir(dir, id), 'concepts');
        const conceptDir = path.join(concepts, params.n);
        const file = inside(concepts, conceptDir) && screenFile(conceptDir, readJson(conceptDir, path.join(conceptDir, 'concept.json')), params.screen);
        const html = file && readText(conceptDir, file);
        if (html == null) throw missing('There is no such screen.');
        const data = Buffer.from(withPicker(res.forOwner ? html : machineFolders()(html)));
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': data.length, 'cache-control': 'no-cache', 'content-security-policy': SCREEN_POLICY });
        res.end(data);
      },
    },
    {
      method: 'GET',
      path: '/api/projects/:p/features/:f/concepts/:n/app',
      action: 'read',
      handler({ params, res }, { projectDirOf, featureOf, missing }) {
        const dir = projectDirOf(params.p);
        const source = conceptSource(dir, featureOf(dir, params.f), params.n);
        const html = source && readText(source.folder, path.join(source.folder, APP_FILE));
        if (html == null) throw missing('This concept has no demo yet.');
        const data = Buffer.from(withPicker(res.forOwner ? html : machineFolders()(html), true));
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': data.length, 'cache-control': 'no-cache', 'content-security-policy': APP_POLICY });
        res.end(data);
      },
    },
    {
      method: 'POST',
      path: '/api/projects/:p/features/:f/concepts/:n/app',
      action: 'run',
      handler(request, { projectDirOf, featureOf, readRecord, featureJob, missing, conflict }) {
        const { params } = request;
        const dir = projectDirOf(params.p);
        const id = featureOf(dir, params.f);
        const record = readRecord(dir, id);
        if (!conceptOf(record)) throw conflict('Make a demo turns a concept into a clickable demo: start a concept to use it.');
        if (record.handoff) throw conflict('This slice is handed off, so its concepts are frozen.');
        const source = conceptSource(dir, id, params.n);
        if (!source) throw missing('There is no such concept.');
        if (!source.screens.length) throw conflict('This concept has no screens yet: draw them first.');
        if (!appTarget(source.root, source.folder)) throw conflict('app/ in this concept\'s folder is a link or not a folder. Remove it, then Make a demo.');
        return featureJob(request, 'concept-app', 'app', (ctx) => runConceptApp(ctx, source), { stage: 'app', concept: source.n, name: source.concept?.name });
      },
    },
  ],
};

export function registerConceptsServer() {
  registerHttpPackage(conceptsHttpPackage);
}
