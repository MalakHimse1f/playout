// h() reads only a tag and dot classes. A "[data-x=y]" written in the tag becomes part of the class
// name, so every style for that element is silently lost.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '../../src/web/js');

test('no element tag carries an attribute selector', () => {
  const found = [];
  for (const file of fs.readdirSync(root, { recursive: true }).filter((f) => f.endsWith('.js'))) {
    fs.readFileSync(path.join(root, file), 'utf8').split('\n').forEach((line, i) => {
      if (/\bh\((['"`])[a-z0-9]*(\.[\w-]+|\$\{[^}]*\})*\[/.test(line)) found.push(`${file}:${i + 1}`);
    });
  }
  assert.deepEqual(found, []);
});
