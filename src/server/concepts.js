// The concepts canvas's reads (PL-182): what concept autopilot (PL-181) wrote under
// .playout/features/<id>/autopilot/, read-only. The folder's shape is in work/PL-182/item.md.
//
//   GET /api/projects/:p/features/:f/concepts                      run state, assumptions, research, each concept
//   GET /api/projects/:p/features/:f/concepts/:n/screens/:screen   one screen's HTML, for a sandboxed iframe
//
// A screen is agent-written HTML. It is served with a CSP sandbox in an opaque origin, with no network, and only
// Playout's own picker script runs (by nonce): the screen's scripts never run, and nothing in it reaches the page
// or the API. The picker only posts which data-el was clicked to the parent, and outlines what the parent asks.
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import { registerHttpPackage } from './http.js';
import { machineFolders } from './mask.js';
import { featureDir } from './store.js';

const N = /^[1-9]\d?$/;
const SCREEN = /^[a-z0-9][a-z0-9-]*$/i;
const FILE = /^screens\/[a-z0-9][a-z0-9-]*\.html$/i;

const str = (v, max = 2000) => (typeof v === 'string' ? v.slice(0, max) : '');
const readJson = (file) => { try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch { return null; } };
const readText = (file) => { try { return fs.readFileSync(file, 'utf8'); } catch { return null; } };

export const autopilotDir = (dir, id) => path.join(featureDir(dir, id), 'autopilot');

/** The screen file a concept names, kept inside its screens/ folder. Null when the screen is not listed. */
function screenFile(conceptDir, concept, screenId) {
  const entry = (Array.isArray(concept?.screens) ? concept.screens : []).find((s) => s?.id === screenId);
  if (!entry) return null;
  const file = FILE.test(entry.file ?? '') ? entry.file : `screens/${screenId}.html`;
  return path.join(conceptDir, file);
}

/** Every concepts/<n>/ with a readable concept.json, in number order. */
export function readConcepts(dir, id) {
  const root = path.join(autopilotDir(dir, id), 'concepts');
  let names = [];
  try { names = fs.readdirSync(root).filter((n) => N.test(n)).sort((a, b) => a - b); } catch { /* none yet */ }
  return names.flatMap((n) => {
    const c = readJson(path.join(root, n, 'concept.json'));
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
      spec: readText(path.join(root, n, 'spec.md')) ?? '',
    }];
  });
}

/** The policy a screen is served under. No allow-same-origin: the screen gets an opaque origin. */
export const screenPolicy = (nonce) => `sandbox allow-scripts; default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:; script-src 'nonce-${nonce}'; base-uri 'none'; form-action 'none'`;

// Posts the data-el a click lands on to the parent; outlines the element the parent names (hover or selected).
const PICKER = `(()=>{const s=document.createElement('style');s.textContent='[data-el]{cursor:pointer}[data-po-on]{outline:2px solid #2f6fed!important;outline-offset:2px}[data-po-hover]{outline:2px dashed #2f6fed!important;outline-offset:2px}';document.head.append(s);
const mark=(a,id)=>{for(const e of document.querySelectorAll('['+a+']'))e.removeAttribute(a);if(id)for(const e of document.querySelectorAll('[data-el]'))if(e.dataset.el===id){e.setAttribute(a,'');if(a==='data-po-on')e.scrollIntoView({block:'nearest'});}};
addEventListener('click',(e)=>{e.preventDefault();const t=e.target.closest('[data-el]');parent.postMessage({playout:'pick',el:t?t.dataset.el:null},'*');},true);
addEventListener('message',(e)=>{if(e.source!==parent)return;const d=e.data||{};if(d.playout==='mark')mark(d.hover?'data-po-hover':'data-po-on',typeof d.el==='string'?d.el:null);});})();`;

/** The screen's HTML with the picker added at its end, under `nonce`. */
export function withPicker(html, nonce) {
  const script = `<script nonce="${nonce}">${PICKER}</script>`;
  return /<\/body>/i.test(html) ? html.replace(/<\/body>(?![\s\S]*<\/body>)/i, `${script}</body>`) : html + script;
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
        const run = readJson(path.join(root, 'run.json')) ?? {};
        return {
          state: str(run.state, 20) || null,
          assumptions: (Array.isArray(run.assumptions) ? run.assumptions : []).map((a) => ({ question: str(a?.question), answer: str(a?.answer), why: str(a?.why) })),
          research: readText(path.join(root, 'research.md')),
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
        const conceptDir = path.join(autopilotDir(dir, id), 'concepts', params.n);
        const file = screenFile(conceptDir, readJson(path.join(conceptDir, 'concept.json')), params.screen);
        const html = file && readText(file);
        if (html == null) throw missing('There is no such screen.');
        const nonce = crypto.randomBytes(16).toString('base64');
        const data = Buffer.from(withPicker(res.forOwner ? html : machineFolders()(html), nonce));
        res.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'content-length': data.length, 'cache-control': 'no-cache', 'content-security-policy': screenPolicy(nonce) });
        res.end(data);
      },
    },
  ],
};

export function registerConceptsServer() {
  registerHttpPackage(conceptsHttpPackage);
}
