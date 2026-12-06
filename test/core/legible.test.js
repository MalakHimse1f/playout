import assert from 'node:assert/strict';
import test from 'node:test';

import { contrast } from '../../src/core/color.js';
import { fontFamilyProblem, fontStack, readableOn } from '../../src/core/legible.js';

test('readable text on a fill is black or white by measured contrast, not a luminance switch', () => {
  // #ff5a36 has luminance about 0.29: a 0.4 switch picked white (3.1:1); black measures 6.8:1.
  assert.equal(readableOn('#ff5a36'), '#000000');
  assert.equal(readableOn('#111214'), '#ffffff');
  assert.equal(readableOn('#ffffff'), '#000000');
  assert.equal(readableOn('#000000'), '#ffffff');
  for (let n = 0; n < 4096; n += 37) {
    const hex = `#${[n >> 8, (n >> 4) & 15, n & 15].map((x) => (x * 17).toString(16).padStart(2, '0')).join('')}`;
    const other = readableOn(hex) === '#ffffff' ? '#000000' : '#ffffff';
    assert.ok(contrast(hex, readableOn(hex)) >= contrast(hex, other), `${hex} takes the color with more contrast`);
  }
});

test('a font family is kept as a CSS list: each name quoted unless a keyword, with a fallback unless it ends in a generic', () => {
  assert.equal(fontStack('SF Pro Text'), "'SF Pro Text',system-ui,sans-serif");
  assert.equal(fontStack('"Inter", sans-serif'), "'Inter',sans-serif");
  assert.equal(fontStack("'Source Serif 4', Georgia, serif"), "'Source Serif 4','Georgia',serif");
  assert.equal(fontStack('-apple-system, BlinkMacSystemFont, "Segoe UI"'), "-apple-system,'BlinkMacSystemFont','Segoe UI',system-ui,sans-serif");
  assert.equal(fontStack('Hiragino Sans'), "'Hiragino Sans',system-ui,sans-serif");
  assert.equal(fontStack('ヒラギノ角ゴシック'), "'ヒラギノ角ゴシック',system-ui,sans-serif", 'names in any script are kept');
  // Scripts whose letters carry combining marks (Devanagari, Thai) keep them: dropping a mark names another font.
  assert.equal(fontStack('मुक्त'), "'मुक्त',system-ui,sans-serif");
  assert.equal(fontStack('สารบรรณ'), "'สารบรรณ',system-ui,sans-serif");
  // A family that never passed the check still draws as safe CSS.
  assert.equal(fontStack("Inter';}body{color:red"), "'Interbodycolorred',system-ui,sans-serif");
  assert.equal(fontStack(''), 'system-ui,sans-serif');
});

test('a font family is checked as a list, not only for being empty', () => {
  for (const ok of ['Inter', 'SF Pro Text', '"Inter", sans-serif', "'Source Serif 4', serif", 'system-ui', 'Noto Sans JP', 'मुक्त, sans-serif', 'ไทยสารบรรณ']) assert.equal(fontFamilyProblem(ok), null, ok);
  assert.equal(fontFamilyProblem('  '), 'name the font family');
  assert.match(fontFamilyProblem('Inter,, sans-serif'), /empty name between commas/);
  assert.match(fontFamilyProblem('Inter, '), /empty name between commas/);
  assert.match(fontFamilyProblem('"Inter, sans-serif'), /matching quotes/);
  assert.match(fontFamilyProblem('Inter; color: red'), /"Inter; color: red": use only letters, digits, spaces, dots, hyphens and underscores/);
  assert.match(fontFamilyProblem('Inter {x}'), /use only letters/);
});
