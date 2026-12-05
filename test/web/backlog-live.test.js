// The web client hears the server's `backlog` event (a BACKLOG.md or work/ file changed outside Playout) and hands
// it to its handler, as it does every other live event.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { test } from 'node:test';

test('the event stream passes a backlog event to the backlog handler', async () => {
  const sources = [];
  globalThis.EventSource = class {
    static OPEN = 1;
    static CLOSED = 2;
    constructor(url) { this.url = url; this.listeners = {}; this.readyState = 1; sources.push(this); }
    addEventListener(type, fn) { (this.listeners[type] ??= []).push(fn); }
    close() { this.readyState = 2; }
    emit(type, data) { for (const fn of this.listeners[type] ?? []) fn({ data: JSON.stringify(data) }); }
  };
  globalThis.addEventListener ??= () => {};
  globalThis.removeEventListener ??= () => {};
  const { events } = await import('../../src/web/js/api.js');
  const heard = [];
  const stop = events({ project: 'p1' }, { backlog: (data) => heard.push(data) });
  sources[0].emit('backlog', { project: 'p1', repo: 'app', items: ['SS-040'] });
  assert.deepEqual(heard, [{ project: 'p1', repo: 'app', items: ['SS-040'] }]);
  stop?.();
});

test('the app reads the project again on a backlog event, through its live refresh', () => {
  const source = fs.readFileSync(new URL('../../src/web/js/state.js', import.meta.url), 'utf8');
  const handler = /backlog: \(data\) => \{([\s\S]*?)\n    \},/.exec(source)?.[1] ?? '';
  assert.match(handler, /liveRefresh\('project'\)/);
});

test('on a backlog event the app fetches that folder\'s backlog into its state', async () => {
  const asked = [];
  globalThis.fetch = async (url) => { asked.push(url); return { ok: true, status: 200, text: async () => '{"rows":[]}', headers: new Map() }; };
  const { api } = await import('../../src/web/js/api.js');
  assert.deepEqual(await api.backlog('p1', 'api folder'), { rows: [] });
  assert.deepEqual(asked, ['/api/projects/p1/backlog?repo=api%20folder']);
  const source = fs.readFileSync(new URL('../../src/web/js/state.js', import.meta.url), 'utf8');
  const handler = /backlog: \(data\) => \{([\s\S]*?)\n    \},/.exec(source)?.[1] ?? '';
  assert.match(handler, /actions\.refreshBacklog\(data\.repo/);
  const refresh = /async refreshBacklog\(repo\) \{([\s\S]*?)\n  \},/.exec(source)?.[1] ?? '';
  assert.match(refresh, /api\.backlog\(project, repo\)/);
  // Keyed by the label the server gives, so the primary read with no repo and an event naming it are one entry (PL-102).
  assert.match(refresh, /backlogs: \{ \.\.\.s\.backlogs, \[backlog\.repo \?\? repo \?\? ''\]: backlog \}/);
});

test('the project page says when the files could not be moved over, and which folder was attached on another Mac', () => {
  const source = fs.readFileSync(new URL('../../src/web/js/views/project.js', import.meta.url), 'utf8');
  const aside = /function paintAside\(project, visitor\) \{([\s\S]*?)\n  \}/.exec(source)?.[1] ?? '';
  assert.match(aside, /project\.moveProblem/);
  assert.match(aside, /project\.absent \?\? \[\]\)\.map\(\(a\) => a\.why\)/);
  assert.ok(aside.indexOf('moveProblem') < aside.indexOf('blank('), 'said before anything else on the page');
});
