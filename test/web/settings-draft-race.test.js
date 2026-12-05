// A desktop settings draft saved after an outside edit to playout.json (docs/REPOSITORY-FORMAT.md section 6): the
// draft in src/web/js/settings/draft.js runs here against the server's own write (prepareSettingsWrite and
// commitSettings on a throwaway project), so the revision it names is checked as Playout checks it.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { registerHooks } from 'node:module';
import path from 'node:path';
import { test } from 'node:test';

import { commitSettings, prepareSettingsWrite } from '../../src/server/settings-log.js';
import { readProject } from '../../src/server/store.js';
import { projectFiles, tempDir, useHome, write } from '../server/helpers.js';

const src = new URL('../../src/', import.meta.url);
const web = new URL('web/js/', src).href;
const stub = (code) => ({ url: `data:text/javascript,${encodeURIComponent(code)}`, shortCircuit: true });
// The draft without a browser: /core/ from the source tree, and the page's api, state and ui as small stand-ins.
registerHooks({
  resolve(spec, context, next) {
    if (spec.startsWith('/core/')) return next(new URL(spec.slice(1), src).href, context);
    if (!context.parentURL?.startsWith(web)) return next(spec, context);
    const url = new URL(spec, context.parentURL).href;
    if (url === `${web}api.js`) return stub('export const api = new Proxy({}, { get: (_, key) => globalThis.__api[key] });');
    if (url === `${web}state.js`) return stub('export const actions = { openProject: async () => {} }; export const routingFor = () => ({}); export const STAGE_NAMES = {};');
    if (url === `${web}ui.js`) return stub('export const plural = (n, w, m = `${w}s`) => `${n} ${n === 1 ? w : m}`; export const h = () => null; export const icon = () => null; export const initials = () => ""; export const seatName = (s) => s;');
    return next(spec, context);
  },
});
globalThis.addEventListener ??= () => {};
const { draftsFor } = await import(`${web}settings/draft.js`);

/** A throwaway project, and the api the draft talks to: reads and the playout.json save, as the server does them. */
function project(t, { afterRead } = {}) {
  useHome(t);
  const dir = tempDir(t);
  write(dir, projectFiles());
  const file = path.join(dir, '.playout', 'playout.json');
  const detail = () => ({ id: 'p', ...readProject(dir) });
  globalThis.__api = {
    project: async () => { const read = detail(); afterRead?.(file); return read; },
    writeProjectFile: async (_, name, text, { base, requestId }) => {
      const state = prepareSettingsWrite(dir, { base, requestId, file: name, required: true });
      commitSettings(dir, state, new Map([[name, text]]), { who: { by: 'Lane', seat: 'product', at: new Date().toISOString() }, via: 'file' });
      return detail();
    },
  };
  const edit = (change) => fs.writeFileSync(file, `${JSON.stringify(change(JSON.parse(fs.readFileSync(file, 'utf8'))), null, 2)}\n`);
  return { dir, file, start: detail(), edit, now: () => JSON.parse(fs.readFileSync(file, 'utf8')) };
}

test('a desktop draft begun before an outside edit of the same setting is refused, and the outside edit stays', async (t) => {
  const p = project(t);
  const { settings: d } = draftsFor({ ...p.start, id: `same-${Date.now()}` });
  d.set(['name'], 'Mine');
  p.edit((s) => ({ ...s, name: 'Theirs' }));
  assert.equal(await d.save(), false, 'refused');
  assert.match(d.error, /changed on disk/);
  assert.equal(p.now().name, 'Theirs', 'the outside edit stays');
});

test('an outside edit that lands after the save read the file again is refused by the revision the save names', async (t) => {
  // The edit comes between the save's fresh read and its write: the save names the revision it read, now old.
  let once = true;
  const p = project(t, { afterRead: () => { if (once) { once = false; p.edit((s) => ({ ...s, name: 'Theirs' })); } } });
  const { settings: d } = draftsFor({ ...p.start, id: `late-${Date.now()}` });
  d.set(['name'], 'Mine');
  assert.equal(await d.save(), false, 'refused');
  assert.match(d.error, /changed/i);
  assert.equal(p.now().name, 'Theirs', 'the outside edit stays');
});

test('an outside edit of another setting is kept: the draft is refused, and saves on top of it once discarded and redone', async (t) => {
  const p = project(t);
  const { settings: d } = draftsFor({ ...p.start, id: `other-${Date.now()}` });
  d.set(['name'], 'Mine');
  p.edit((s) => ({ ...s, research: 'web' }));
  assert.equal(await d.save(), false, 'refused');
  assert.equal(p.now().research, 'web', 'the outside edit stays');
  d.discard();
  d.set(['name'], 'Mine');
  assert.equal(await d.save(), true, d.error);
  assert.equal(p.now().name, 'Mine');
  assert.equal(p.now().research, 'web', 'the outside edit stays');
});

// PL-100: a save rewrites the whole file, so an outside edit of formatting alone is refused, never dropped.
const reorder = (file) => {
  const value = JSON.parse(fs.readFileSync(file, 'utf8'));
  const text = `${JSON.stringify(Object.fromEntries(Object.entries(value).reverse()), null, 2)}\n\n`;
  fs.writeFileSync(file, text);
  return text;
};

test('an outside edit that only reorders keys after a draft began is refused, the reordered file stays, and the error says what to do', async (t) => {
  const p = project(t);
  const { settings: d } = draftsFor({ ...p.start, id: `order-${Date.now()}` });
  d.set(['name'], 'Mine');
  const theirs = reorder(p.file);
  assert.equal(await d.save(), false, 'refused');
  assert.match(d.error, /changed on disk/);
  assert.match(d.error, /Discard your draft/);
  assert.equal(fs.readFileSync(p.file, 'utf8'), theirs, 'the outside formatting stays');
  d.discard();
  d.set(['name'], 'Mine');
  assert.equal(await d.save(), true, d.error);
  assert.equal(p.now().name, 'Mine');
});

test('a reorder that lands after the save read the file again is refused by the byte revision the save names', async (t) => {
  let theirs, once = true;
  const p = project(t, { afterRead: (file) => { if (once) { once = false; theirs = reorder(file); } } });
  const { settings: d } = draftsFor({ ...p.start, id: `order-late-${Date.now()}` });
  d.set(['name'], 'Mine');
  assert.equal(await d.save(), false, 'refused');
  assert.equal(fs.readFileSync(p.file, 'utf8'), theirs, 'the outside formatting stays');
});
