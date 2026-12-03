// Draws the example screens into test/kit/out/ for a person to look at.
//   node test/kit/render.js --write
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { EXAMPLES } from '../../kits/components/examples.js';
import { findBrowser } from '../../src/server/raster.js';
import { contactSheet, renderWires } from '../../src/server/sheets.js';

// `node --test` also picks this file up; it only draws when asked to.
if (process.argv.includes('--write')) {
  const out = path.join(path.dirname(fileURLToPath(import.meta.url)), 'out');
  console.log('browser:', findBrowser());
  const files = await renderWires(EXAMPLES, { outDir: out });
  for (const f of files) console.log(f.ok ? `${f.width}x${f.height}` : `FAILED ${f.error}`, f.file);
  const sheet = await contactSheet(files.filter(f => f.ok).map(f => f.file), { out: path.join(out, 'contact-sheet.png'), title: 'Habit tracker examples', columns: 3 });
  console.log(`${sheet.width}x${sheet.height}`, sheet.file);
  if (files.some(f => !f.ok)) process.exitCode = 1;
}
