// PL-021: a part's row in the Layout inspector reads by the part's name. Its internal id and kind stay out of the
// row, while the row still lights and pins the right part on the drawing by that id.
import assert from 'node:assert/strict';
import fs from 'node:fs';
import test from 'node:test';

const source = fs.readFileSync(new URL('../../src/web/js/layout/inspect.js', import.meta.url), 'utf8');
const partRow = source.slice(source.indexOf('function partRow('), source.indexOf('function scenarioRow('));

test('a part row shows the readable name, not the internal id or kind', () => {
  assert.match(partRow, /h\('b', p\.name\)/);
  assert.doesNotMatch(partRow, /h\('code', p\.id\)/, 'the row prints the internal part id');
  assert.doesNotMatch(partRow, /p\.node/, 'the row prints the part kind');
  assert.doesNotMatch(fs.readFileSync(new URL('../../src/web/css/layout.css', import.meta.url), 'utf8'), /\.ly-pi\b/);
});

test('a part row still lights and pins its own part by id', () => {
  assert.match(partRow, /data: \{ id: p\.id/);
  assert.match(partRow, /hovered = p\.id; mark\(\)/);
  assert.match(partRow, /pinned = pinned === p\.id \? null : p\.id; mark\(\)/);
  assert.match(source, /row\.classList\.toggle\('lit', row\.dataset\.id === lit\(\)\)/);
});
