// Legible text, shared by the Visual step's device sample, the prototype and the visual direction check (PL-147):
// the text color that reads on a fill, and a font-family list kept as a list CSS can use. Also the plain words for a
// file Playout could not write (PL-168, PL-169).
// No dependencies beyond color.js, so it loads in Node and in the browser alike.

import { contrast } from './color.js';

/** Black or white, whichever has more measured contrast (WCAG) on the "#rrggbb" fill; white on a tie. */
export const readableOn = (hex) => (contrast(hex, '#ffffff') >= contrast(hex, '#000000') ? '#ffffff' : '#000000');

// CSS's generic families: never quoted, and a list that ends in one needs no fallback of ours.
const GENERIC = new Set(['serif', 'sans-serif', 'monospace', 'cursive', 'fantasy', 'system-ui', 'ui-serif', 'ui-sans-serif', 'ui-monospace', 'ui-rounded', 'emoji', 'math', 'fangsong']);
// Names a browser reads only unquoted.
const BARE = new Set([...GENERIC, '-apple-system']);
// What a font name may hold: letters (with their combining marks) and digits in any script, spaces, dots, hyphens and
// underscores. Nothing here can end a CSS string or declaration.
const NAME = /^[\p{L}\p{M}\p{N} ._-]+$/u;
const NOT_NAME = /[^\p{L}\p{M}\p{N} ._-]/gu;

/** The parts of a CSS font-family list, trimmed and in order: '"Inter", sans-serif' gives ['"Inter"', 'sans-serif']. */
const parts = (family) => String(family ?? '').split(',').map((part) => part.trim());
const unquote = (part) => part.replace(/^(["'])(.*)\1$/, '$2').trim();

/** What is wrong with a font family as a direction gives it (one name, or a CSS list), or null when it is usable. */
export function fontFamilyProblem(family) {
  if (!String(family ?? '').trim()) return 'name the font family';
  for (const part of parts(family)) {
    if (!part) return 'has an empty name between commas; remove the extra comma';
    const name = unquote(part);
    if (/["']/.test(name)) return `"${part}": put matching quotes around the whole name, or none`;
    if (!NAME.test(name)) return `"${name}": use only letters, digits, spaces, dots, hyphens and underscores in a font name, and commas between names, e.g. "Inter", sans-serif`;
  }
  return null;
}

/**
 * A font family as a CSS font-family value: each name kept, quoted unless it is a keyword, characters a name may not
 * hold dropped, and `system-ui,sans-serif` after it unless it already ends in a generic family.
 * 'SF Pro Text' gives `'SF Pro Text',system-ui,sans-serif`; '"Inter", sans-serif' gives `'Inter',sans-serif`.
 */
export function fontStack(family) {
  const names = parts(family).map((part) => unquote(part).replace(NOT_NAME, '').trim()).filter(Boolean);
  const css = names.map((name) => (BARE.has(name.toLowerCase()) ? name.toLowerCase() : `'${name}'`));
  if (!names.some((name) => GENERIC.has(name.toLowerCase()))) css.push('system-ui', 'sans-serif');
  return css.join(',');
}

/**
 * Why a file could not be written, in plain words, from the system's error code: never the system's message, which
 * names the file's full path on this machine. Said of one file ("it").
 */
export const writeFailureWords = (code) => ({
  EACCES: 'Playout may not write it: the file or its folder is read-only',
  EPERM: 'Playout may not write it: the file or its folder is read-only',
  EBUSY: 'another program has the file open',
  ENOSPC: 'the disk is full',
  EROFS: 'the disk is read-only',
  EISDIR: 'a folder has the name the file needs',
  ENOTDIR: 'a file has the name of a folder it needs',
}[code] ?? `Playout could not write it (${code ?? 'unknown error'})`);

/** Words as a sentence of their own: "a folder has the name the file needs" gives "A folder has the name the file needs." */
export const asSentence = (words) => (words ? `${words[0].toUpperCase()}${words.slice(1)}.` : '');
