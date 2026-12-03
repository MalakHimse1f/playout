// `node --test test/kit/` on Node 22 loads a directory as a module, which is this file.
// Plain `node --test` finds the test files by itself and runs this one too, so then it does nothing.
import path from 'node:path';

if (path.basename(process.argv[1]) !== 'index.js') {
  await import('./wire.test.js');
  await import('./kit.test.js');
  await import('./sheets.test.js');
}
