// Cited evidence has to say what the claim says (PL-219). A claim that an existing screen is there points at a file
// (`ref`). The check is deterministic and needs no agent: every key word of the screen's name has to appear in the
// cited file, as a whole word, in any case. When the file is missing or leaves a key word out, the claim becomes an
// assumption: its footing is `assumed`, it changes the build, and `unsupported` says why. Web links are not checked.

const STOP = new Set(['the', 'and', 'for', 'with', 'existing', 'screen', 'screens', 'page', 'view', 'current', 'app', 'main']);

/** The file a ref names: "App/Home.swift:20" and "PROJECT.md#streak" name App/Home.swift and PROJECT.md. */
export const citedFile = (ref) => String(ref ?? '').trim().replace(/#.*$/, '').replace(/:\d+(-\d+)?(:\d+)?$/, '').trim();

const isLink = (ref) => /^[a-z][a-z0-9+.-]*:\/\//i.test(String(ref ?? '').trim());

/** The words of a claim that the evidence has to contain. */
export function keyWords(text) {
  const words = String(text ?? '').toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];
  const kept = words.filter((w) => w.length >= 3 && !STOP.has(w));
  return [...new Set(kept.length ? kept : words)];
}

/** Whether `content` contains every key word of `claim`. */
export function supports(content, claim) {
  if (typeof content !== 'string') return false;
  const said = new Set(content.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? []);
  const wanted = keyWords(claim);
  return wanted.length > 0 && wanted.every((w) => said.has(w));
}

/**
 * Ground with every existing screen whose cited file does not support it marked assumed. `read(file)` gives the
 * file's text, or null when it cannot be read. Returns the same object when nothing changed.
 */
export function holdUnsupportedClaims(ground, read) {
  const screens = ground?.existing_screens;
  if (!Array.isArray(screens) || !screens.length) return ground;
  let changed = false;
  const held = screens.map((screen) => {
    if (screen.footing === 'assumed' || !screen.ref?.trim() || isLink(screen.ref)) return screen;
    const file = citedFile(screen.ref);
    const content = file ? read(file) : null;
    if (supports(content, screen.name)) return screen;
    changed = true;
    const why = typeof content === 'string'
      ? `${file} does not mention ${keyWords(screen.name).join(' ')}`
      : `${file || screen.ref} could not be read`;
    return { ...screen, footing: 'assumed', changes_build: true, unsupported: `cited evidence: ${why}` };
  });
  return changed ? { ...ground, existing_screens: held } : ground;
}
