// Node 22 treats `node --test test/server/` as "run this folder", which lands here.
// Plain `node --test` finds the test files itself and also runs this file by name: then it does nothing.
import fs from 'node:fs';
import path from 'node:path';

if (path.basename(process.argv[1]) !== 'index.js') {
  for (const name of fs.readdirSync(import.meta.dirname).sort()) {
    if (name.endsWith('.test.js')) await import(`./${name}`);
  }
}
