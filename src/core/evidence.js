// Cited evidence has to say what the claim says (PL-219, PL-439). A claim that cites a file is checked against it,
// deterministically and with no agent: every key word of the claim has to appear in the cited file, as a whole word,
// in any case. When the file is missing or leaves a key word out, the claim becomes an assumption: its footing is
// `assumed` and `unsupported` says why. Web links are not checked.
//
// The claims checked: in ground, an existing screen (its name; any ref but a link is its file, and an unsupported one
// changes the build), a stack line and a support or fixed line (the value), navigation (the pattern), a catalog entry
// (what it is built with) and a convention (its text); in research and decisions, a settled line (its text); in facts,
// what a fact found (PL-601). Those other than a screen are checked when their ref names one file ("PROJECT.md",
// "src/db.ts:12"), and a settled line when its source does ("PROJECT.md: data stays on the device"). A ref that is a
// person, a pinned scan or words ("stated by Lane, 2026-12-01", "Package.swift, 1a2b3c4, 2026-12-01") is not a file.

const STOP = new Set(['the', 'and', 'for', 'with', 'existing', 'screen', 'screens', 'page', 'view', 'current', 'app', 'main']);

/** The file a ref names: "App/Home.swift:20" and "PROJECT.md#streak" name App/Home.swift and PROJECT.md. */
export const citedFile = (ref) => String(ref ?? '').trim().replace(/#.*$/, '').replace(/:\d+(-\d+)?(:\d+)?$/, '').trim();

const isLink = (ref) => /^[a-z][a-z0-9+.-]*:\/\//i.test(String(ref ?? '').trim());

/** The file a ref names when the ref is a file and nothing else: one path, with a folder or an extension. */
const fileRef = (ref) => {
  const file = citedFile(ref);
  return !isLink(ref) && /^[^\s,;]+$/.test(file) && /[\\/]|\.[a-z0-9]+$/i.test(file) ? file : null;
};

/** The files a settled line's source names: each `;` part that is a file, alone or before ": what it says". */
const sourceFiles = (source) => String(source ?? '').split(';').map((part) => fileRef(part.replace(/:\s.*$/, ''))).filter(Boolean);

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

/** `row` as it stands when its cited `files` say `claim`, else as an assumption that says why. */
function held(row, claim, files, read, extra = {}) {
  if (!row || row.footing === 'assumed' || !files.length) return row;
  // Each cited file's texts: more than one when the path is in several folders, and one of those has to say it.
  const texts = files.flatMap((file) => [file ? read(file) : null].flat().filter((text) => typeof text === 'string'));
  if (files.length === 1 ? texts.some((text) => supports(text, claim)) : supports(texts.join('\n'), claim)) return row;
  const named = files.map((file, i) => file || row.ref || `source ${i + 1}`).join(', ');
  const why = texts.length ? `${named} ${files.length > 1 ? 'do' : 'does'} not mention ${keyWords(claim).join(' ')}` : `${named} could not be read`;
  return { ...row, footing: 'assumed', ...extra, unsupported: `cited evidence: ${why}` };
}

/**
 * A stage output with every claim whose cited file does not support it marked assumed (see the top of this file).
 * `read(file)` gives the file's text, a list of texts when the path names a file in several folders (one of them has
 * to say the claim), or null when it cannot be read. Returns the same object when nothing changed.
 */
export function holdUnsupportedClaims(output, read) {
  if (!output || typeof output !== 'object') return output;
  const seen = new Map();
  const once = (file) => {
    if (!seen.has(file)) seen.set(file, read(file));
    return seen.get(file);
  };
  const byRef = (row, claim) => held(row, claim, row?.ref && fileRef(row.ref) ? [fileRef(row.ref)] : [], once);
  const next = { ...output };
  let changed = false;
  const put = (key, value) => {
    if (value === output[key]) return;
    next[key] = value;
    changed = true;
  };
  const rows = (list, check) => {
    if (!Array.isArray(list)) return list;
    const out = list.map(check);
    return out.some((row, i) => row !== list[i]) ? out : list;
  };
  const lines = (group) => {
    if (!group || typeof group !== 'object') return group;
    const out = Object.fromEntries(Object.entries(group).map(([k, line]) => [k, byRef(line, line?.v)]));
    return Object.keys(group).some((k) => out[k] !== group[k]) ? out : group;
  };

  put('stack', rows(output.stack, (line) => byRef(line, line.v)));
  if (output.navigation) put('navigation', byRef(output.navigation, output.navigation.pattern));
  put('catalog', rows(output.catalog, (entry) => byRef(entry, entry.built_with)));
  put('conventions', rows(output.conventions, (line) => byRef(line, line.text)));
  put('existing_screens', rows(output.existing_screens, (screen) => (!screen.ref?.trim() || isLink(screen.ref)
    ? screen
    : held(screen, screen.name, [citedFile(screen.ref)], once, { changes_build: true }))));
  put('supports', lines(output.supports));
  put('fixed', lines(output.fixed));
  put('settled', rows(output.settled, (line) => held(line, line.text, sourceFiles(line.source), once)));
  put('facts', rows(output.facts, (fact) => byRef(fact, fact.found)));
  return changed ? next : output;
}
