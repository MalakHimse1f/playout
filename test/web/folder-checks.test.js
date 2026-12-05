// PL-029: Build and Review name each check's folder, and settings keep each folder's own commands.
import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

const core = new URL('../../src/core/', import.meta.url).href;
const hook = `export const resolve = (spec, context, next) => next(spec.startsWith('/core/') ? ${JSON.stringify(core)} + spec.slice(6) : spec, context);`;
register(`data:text/javascript,${encodeURIComponent(hook)}`);

globalThis.document ??= { addEventListener() {}, removeEventListener() {}, querySelector: () => null };
globalThis.addEventListener ??= () => {};
const { checkCommands, checkName, commandText, progressOf, uncoveredWords } = await import('../../src/web/js/backlog/progress.js');
const { changes, clone, followRenames, problems, write } = await import('../../src/web/js/settings/model.js');

const two = { folders: [{ label: 'iOS app', path: '.' }, { label: 'API', path: '../api' }], checks: { build: 'swift build', folders: { API: { test: 'npm test' } } } };

test('every check command names its folder when there are several, and only then', () => {
  assert.deepEqual(checkCommands(two).map(commandText), ['iOS app: swift build', 'API: npm test']);
  assert.deepEqual(checkCommands({ folders: [{ label: 'app', path: '.' }], checks: { build: 'swift build' } }).map(commandText), ['swift build']);
});

test('a running check and a review result say the folder, and a changed folder with no check reads as not covered', () => {
  const p = progressOf([
    { type: 'check', stage: 'review', check: { name: 'test', folder: 'API', state: 'running', command: 'npm test' } },
    { type: 'check', stage: 'review', check: { name: 'test', state: 'passed', command: 'swift test' } },
  ]);
  assert.deepEqual(p.checks.map((c) => [c.folder, c.name, c.state]), [['API', 'test', 'running'], [undefined, 'test', 'passed']], 'one check per folder, not one per name');
  assert.equal(checkName({ name: 'test', folder: 'API' }), 'Tests in API');
  assert.equal(checkName({ name: 'build' }), 'Build');
  assert.equal(uncoveredWords(['Docs']), ' Docs changed, and no check covers it.');
  assert.equal(uncoveredWords([]), '');
});

test('a folder\'s own commands are a change to save, are held to plain commands, and leave nothing empty behind', () => {
  const base = clone(two);
  const draft = clone(base);
  write(draft, ['checks', 'folders', 'API', 'build'], 'npm run build');
  assert.deepEqual(changes(base, draft).map((c) => [c.label, c.after]), [['Build command in API', 'npm run build']]);
  write(draft, ['checks', 'folders', 'API', 'test'], 'npm test && echo');
  assert.deepEqual(problems(base, draft).map((p) => p.field).filter((f) => f.startsWith('check')), ['check:API:test']);
  write(draft, ['checks', 'folders', 'API', 'test'], undefined);
  write(draft, ['checks', 'folders', 'API', 'build'], undefined);
  assert.equal(draft.checks.folders, undefined, 'no folder with no command is kept');
});

test('a folder renamed in place keeps its check commands under its new label', () => {
  const before = [{ label: 'iOS app', path: '.' }, { label: 'API', path: '../api' }];
  const byFolder = { API: { test: 'npm test' } };
  assert.deepEqual(followRenames(before, [{ label: 'iOS app', path: '.' }, { label: 'Server', path: '../api' }], byFolder), { Server: { test: 'npm test' } });
  assert.equal(followRenames(before, before, byFolder), byFolder, 'nothing renamed, nothing moved');
  assert.equal(followRenames(before, [{ label: 'iOS app', path: '.' }, { label: 'Server', path: '../other' }], byFolder), byFolder, 'another folder is not a rename');
});

test('PL-092: a setup command is a change to save, for the first folder and another, and is not held to plain commands', () => {
  const base = clone(two);
  const draft = clone(base);
  write(draft, ['checks', 'setup'], 'npm ci && cp "$PLAYOUT_OWNER_DIR/.env" .');
  write(draft, ['checks', 'folders', 'API', 'setup'], 'npm ci');
  assert.deepEqual(changes(base, draft).map((c) => [c.label, c.after]), [['Setup command', 'npm ci && cp "$PLAYOUT_OWNER_DIR/.env" .'], ['Setup command in API', 'npm ci']]);
  assert.deepEqual(problems(base, draft).map((p) => p.field).filter((f) => f.startsWith('check')), []);
  assert.deepEqual(checkCommands(draft).map(commandText), ['iOS app: swift build', 'API: npm test'], 'a setup command is not a check');
});
