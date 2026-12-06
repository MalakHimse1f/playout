// A project command as the owner is shown it before trusting it (PL-148), in the app and on the command line alike.
// Control characters (a carriage return or an escape sequence can print one command over another in a terminal),
// bidirectional controls (they show text in another order on a page) and invisible characters are written out as
// <U+XXXX>, so what the owner reads is what runs. What is trusted stays the exact text. No dependencies: it loads in
// Node and in the browser alike.

// By code point: C0 and C1 controls with DEL, the soft hyphen, the Arabic letter mark, the Mongolian vowel separator,
// zero-width spaces and joiners with the directional marks, the line and paragraph separators with the directional
// embeddings and overrides, the word joiner and invisible operators with the directional isolates, and the byte order mark.
const HIDDEN = [[0x0, 0x1f], [0x7f, 0x9f], [0xad, 0xad], [0x61c, 0x61c], [0x180e, 0x180e], [0x200b, 0x200f], [0x2028, 0x202e], [0x2060, 0x2069], [0xfeff, 0xfeff]];
const hidden = (code) => HIDDEN.some(([from, to]) => code >= from && code <= to);
const written = (code) => `<U+${code.toString(16).toUpperCase().padStart(4, '0')}>`;

/** The command with every character that could hide, overwrite or reorder part of it written out as <U+XXXX>. */
export const visibleCommand = (command) => Array.from(String(command), (c) => (hidden(c.codePointAt(0)) ? written(c.codePointAt(0)) : c)).join('');
