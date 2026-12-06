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
  return { dir, file, start: detail(), detail, edit, now: () => JSON.parse(fs.readFileSync(file, 'utf8')) };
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
  // What the save names, and what refuses it: the bytes of playout.json the draft began from, not the settings
  // revision read just before writing (which a reorder after that read changes too, so it would refuse as well).
  const named = [];
  const save = globalThis.__api.writeProjectFile;
  globalThis.__api.writeProjectFile = async (...args) => {
    named.push(args[3].base);
    try { return await save(...args); } catch (error) { named.push(error); throw error; }
  };
  const { settings: d } = draftsFor({ ...p.start, id: `order-late-${Date.now()}` });
  d.set(['name'], 'Mine');
  assert.equal(await d.save(), false, 'refused');
  assert.equal(fs.readFileSync(p.file, 'utf8'), theirs, 'the outside formatting stays');
  assert.equal(named[0], p.start.revisions['playout.json'], 'the save names the revision of the playout.json bytes the draft began from');
  assert.equal(named[1]?.fields?.current?.file, 'playout.json', 'and is refused because those bytes changed');
});

// ---------- PL-157 ----------

test('PL-157: a draft refused because playout.json changed is writable again once the file is back to the bytes it began from', async (t) => {
  const p = project(t);
  const { settings: d } = draftsFor({ ...p.start, id: `back-${Date.now()}` });
  d.set(['name'], 'Mine');
  const original = fs.readFileSync(p.file, 'utf8');
  reorder(p.file);
  assert.equal(await d.save(), false, 'refused while the file is changed');
  assert.match(d.error, /changed on disk/);
  fs.writeFileSync(p.file, original); // the outside edit is undone
  assert.equal(await d.save(), true, d.error);
  assert.equal(d.error, null);
  assert.equal(p.now().name, 'Mine');
});

// Playout's own background saves of playout.json go through the page's real api (as backlog/commands.js remembers a
// build's crew and settings/kit-review.js sets the default kit), here answered by the same server write.
const { api: pageApi, fileBase } = await import('../../src/web/js/api.js');

function serveSaves(t, p) {
  t.mock.method(globalThis, 'fetch', async (url, { method, body }) => {
    assert.equal(method, 'PUT');
    assert.match(String(url), /\/files\/playout\.json$/);
    const { text, ...options } = JSON.parse(body);
    try {
      return new Response(JSON.stringify(await globalThis.__api.writeProjectFile('p', 'playout.json', text, options)), { status: 200, headers: { 'content-type': 'application/json' } });
    } catch (error) {
      return new Response(JSON.stringify({ error: error.message }), { status: error.status ?? 500, headers: { 'content-type': 'application/json' } });
    }
  });
}

test('PL-157: Playout saving a build\'s crew neither refuses a settings draft left open with unsaved edits nor loses them', async (t) => {
  const p = project(t);
  serveSaves(t, p);
  const id = `crew-${Date.now()}`;
  const { settings: d } = draftsFor({ ...p.start, id });
  d.set(['name'], 'Mine');
  // What rememberCrew does: playout.json with the crew, from the project as last read, naming its revision.
  const crew = { lead: { provider: 'claude' }, at_once: 2, builders: [] };
  const read = { ...p.start, id };
  await pageApi.writeProjectFile(id, 'playout.json', `${JSON.stringify({ ...read.settings, crew }, null, 2)}\n`, fileBase(read, 'playout.json', 'crew'));
  draftsFor({ ...p.detail(), id }); // the page reads the project again
  assert.equal(d.error, null, 'the draft is not refused');
  assert.equal(d.now.name, 'Mine', 'its edit stays');
  assert.deepEqual(d.now.crew, crew, 'on top of the crew Playout saved');
  assert.equal(await d.save(), true, d.error);
  assert.equal(p.now().name, 'Mine');
  assert.deepEqual(p.now().crew, crew, 'the crew stays saved');
});

test('PL-157: an outside edit after one of Playout\'s own saves still refuses the draft', async (t) => {
  const p = project(t);
  serveSaves(t, p);
  const id = `crew-outside-${Date.now()}`;
  const { settings: d } = draftsFor({ ...p.start, id });
  d.set(['name'], 'Mine');
  const read = { ...p.start, id };
  await pageApi.writeProjectFile(id, 'playout.json', `${JSON.stringify({ ...read.settings, crew: { lead: { provider: 'claude' }, at_once: 1, builders: [] } }, null, 2)}\n`, fileBase(read, 'playout.json', 'crew'));
  const theirs = reorder(p.file);
  assert.equal(await d.save(), false, 'refused');
  assert.match(d.error, /changed on disk/);
  assert.equal(fs.readFileSync(p.file, 'utf8'), theirs, 'the outside formatting stays');
});

test('PL-157: one of Playout\'s own saves changing a setting the draft also changed refuses the draft, and neither is written over', async (t) => {
  const p = project(t);
  serveSaves(t, p);
  const id = `own-same-${Date.now()}`;
  const { settings: d } = draftsFor({ ...p.start, id });
  d.set(['name'], 'Mine');
  const read = { ...p.start, id };
  await pageApi.writeProjectFile(id, 'playout.json', `${JSON.stringify({ ...read.settings, name: 'Playout\'s' }, null, 2)}\n`, fileBase(read, 'playout.json', 'crew'));
  draftsFor({ ...p.detail(), id });
  assert.equal(await d.save(), false, 'refused');
  assert.match(d.error, /same settings changed/);
  assert.equal(p.now().name, 'Playout\'s', 'Playout\'s save stays');
  assert.equal(d.now.name, 'Mine', 'and the draft keeps its edit');
});
