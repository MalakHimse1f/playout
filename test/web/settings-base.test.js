// Every desktop write of a project file names the revision it was based on (docs/REPOSITORY-FORMAT.md section 6):
// the crew, the in-flight rule, the team rules, a new project started from another, and the PROJECT.md and
// AGENTS.md drafts, which keep the revision (SHA-256 of the bytes) their text was read at.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

const web = new URL('../../src/web/js/', import.meta.url);
const files = (dir) => fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? files(path.join(dir, e.name)) : e.name.endsWith('.js') ? [path.join(dir, e.name)] : []));

test('no desktop write of a project file or template goes without a base', () => {
  const calls = files(web.pathname).flatMap((file) => [...fs.readFileSync(file, 'utf8').matchAll(/api\.(writeProjectFile|writeTemplate)\(([^;]*?)\);/g)]
    .map((m) => ({ where: path.relative(web.pathname, file), args: m[2] })));
  assert.ok(calls.length >= 9);
  for (const { where, args } of calls) assert.match(args, /fileBase\(|base:|saveRequest\(/, `${where}: ${args}`);
  for (const rel of ['backlog/commands.js', 'bar/tools.js', 'views/home.js']) assert.match(fs.readFileSync(new URL(rel, web), 'utf8'), /fileBase\(/, rel);
});

test('a PROJECT.md or AGENTS.md draft saves on the revision its text was read at, not one read just before', () => {
  const draft = fs.readFileSync(new URL('settings/draft.js', web), 'utf8');
  const save = /function fileDraft[\s\S]*?async save\(\) \{([\s\S]*?)\n    \},/.exec(draft)?.[1] ?? '';
  assert.match(save, /base: d\.rev \?\? fresh\.revision/);
  assert.match(draft, /rev: project\.revisions\?\.\[name\]/);
  assert.match(draft, /\.sync\(project\.projectMd, project\.revisions\?\.\['PROJECT\.md'\]\)/);
});

test('PL-157: the default kit save names the revision of playout.json\'s bytes, so a settings draft left open takes it as Playout\'s own', () => {
  // A settings revision (project.revision) is not one a draft's byte revision can follow (settings/own-writes.js).
  const review = fs.readFileSync(new URL('settings/kit-review.js', web), 'utf8');
  const save = /api\.writeProjectFile\(p, 'playout\.json', fileText\(\{ \.\.\.project\.settings, kit: next \}\), ([^;]*?)\);/.exec(review)?.[1];
  assert.ok(save, 'the default kit save is found');
  assert.match(save, /^fileBase\(project, 'playout\.json', 'kit-default'\)$/);
});
