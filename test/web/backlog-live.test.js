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
