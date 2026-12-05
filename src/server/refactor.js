// The refactor board's reads (PL-197): what the refactor research (PL-196) wrote under
// .playout/features/<id>/refactor/, read-only. The file's shape is in docs/REPOSITORY-FORMAT.md, section 5.
//
//   GET /api/projects/:p/features/:f/refactor                 the board: steps, rows, cells, findings, each image's size
//   GET /api/projects/:p/features/:f/refactor/images/:name    one image, as a raster file and nothing else
//
// The board is data: Playout lays it out (src/web/js/board/layout.js). Images are PNG, JPEG, GIF or WebP files from
// refactor/images/, checked by their bytes and served with a policy that lets nothing in them run. SVG is refused:
// opened on its own it is a page.
import fs from 'node:fs';
import path from 'node:path';

import { BOARD_LIMITS, boardWithinLimits } from '../core/refactor.js';
import { inside } from './concepts.js';
import { registerHttpPackage } from './http.js';
import { featureDir } from './store.js';

export const refactorDir = (projectDir, featureId) => path.join(featureDir(projectDir, featureId), 'refactor');

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const IMAGE = /^images\/([a-z0-9][a-z0-9._-]{0,119})$/i;
const NAME = /^[a-z0-9][a-z0-9._-]{0,119}$/i;
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
// What is read at all, before BOARD_LIMITS: room for every app the research keeps (MAX_APPS) and its whole flow.
const LIMITS = { steps: 24, rows: 16, screens: 24, findings: 40 };
const IMAGE_POLICY = "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox";

const str = (v, max = 400) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const id = (v) => (typeof v === 'string' && ID.test(v) ? v : null);

/** A source as { name, url }: the url only when it is http or https. Null when it names nothing. */
function sourceOf(v) {
  if (typeof v === 'string') v = { name: v };
  if (!v || typeof v !== 'object') return null;
  const name = str(v.name, 80);
  let url = '';
  try {
    const parsed = new URL(str(v.url, 1000));
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') url = parsed.href;
  } catch { /* no link */ }
  if (!name && !url) return null;
  return { name: name || new URL(url).hostname.replace(/^www\./, ''), url };
}

/** { w, h, type } of a PNG, GIF, JPEG or WebP file, read from its first bytes. Null when it is none of them. */
export function imageSize(file) {
  let head;
  try {
    const fd = fs.openSync(file, 'r');
    try {
      head = Buffer.alloc(64 * 1024);
      head = head.subarray(0, fs.readSync(fd, head, 0, head.length, 0));
    } finally { fs.closeSync(fd); }
  } catch { return null; }
  const size = (w, h, type) => (w > 0 && h > 0 ? { w, h, type } : null);
  if (head.length >= 24 && head.readUInt32BE(0) === 0x89504e47 && head.toString('ascii', 12, 16) === 'IHDR') return size(head.readUInt32BE(16), head.readUInt32BE(20), 'image/png');
  if (head.length >= 10 && head.toString('ascii', 0, 3) === 'GIF') return size(head.readUInt16LE(6), head.readUInt16LE(8), 'image/gif');
  if (head.length >= 30 && head.toString('ascii', 0, 4) === 'RIFF' && head.toString('ascii', 8, 12) === 'WEBP') {
    const kind = head.toString('ascii', 12, 16);
    if (kind === 'VP8X') return size(1 + head.readUIntLE(24, 3), 1 + head.readUIntLE(27, 3), 'image/webp');
    if (kind === 'VP8 ') return size(head.readUInt16LE(26) & 0x3fff, head.readUInt16LE(28) & 0x3fff, 'image/webp');
    if (kind === 'VP8L') { const b = head.readUInt32LE(21); return size(1 + (b & 0x3fff), 1 + ((b >> 14) & 0x3fff), 'image/webp'); }
    return null;
  }
  if (head.length >= 4 && head[0] === 0xff && head[1] === 0xd8) {
    let at = 2;
    while (at + 9 < head.length) {
      if (head[at] !== 0xff) return null;
      const marker = head[at + 1];
      const length = head.readUInt16BE(at + 2);
      if (marker >= 0xc0 && marker <= 0xcf && ![0xc4, 0xc8, 0xcc].includes(marker)) return size(head.readUInt16BE(at + 7), head.readUInt16BE(at + 5), 'image/jpeg');
      at += 2 + length;
    }
  }
  return null;
}

/**
 * The image a card names: { file, w, h, type }, when it is really inside refactor/images/ (symlinks followed) and its
 * bytes are the raster image its name says. Null otherwise: a name Playout does not serve, a link out, a disguised file.
 */
function imageFile(root, name) {
  const type = NAME.test(name ?? '') && IMAGE_TYPES[path.extname(name).toLowerCase()];
  const file = type && inside(path.join(root, 'images'), path.join(root, 'images', name));
  const size = file && imageSize(file);
  return size && size.type === type ? { file, ...size } : null;
}

/**
 * board.json as the page draws it (docs/REPOSITORY-FORMAT.md section 5): unknown fields dropped, text cut to length, ids
 * checked, every image's size read from its file, and the limits of BOARD_LIMITS kept (the first steps, apps past the
 * first three shown on request, the first findings, one arrow per finding). A board in PL-197's older shape (groups,
 * cards, arrows) is read through legacyBoard. Null when there is no readable board.
 */
export function readBoard(dir, featureId) {
  const root = refactorDir(dir, featureId);
  const file = inside(root, path.join(root, 'board.json'));
  let raw;
  try { raw = file && JSON.parse(fs.readFileSync(file, 'utf8')); } catch { raw = null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  if (!Array.isArray(raw.steps) && (Array.isArray(raw.groups) || Array.isArray(raw.cards))) raw = legacyBoard(raw);

  const seen = new Set();
  const fresh = (v) => { const ok = id(v); if (!ok || seen.has(ok)) return null; seen.add(ok); return ok; };
  const list = (v, max) => (Array.isArray(v) ? v.slice(0, max) : []);

  const steps = [];
  for (const s of list(raw.steps, LIMITS.steps)) {
    const sid = fresh(s?.id);
    if (sid) steps.push({ id: sid, title: str(s.title, 60) || sid });
  }
  const rows = [];
  for (const r of list(raw.rows, LIMITS.rows)) {
    const rid = fresh(r?.id);
    if (!rid) continue;
    const yours = r.kind === 'yours';
    if (yours && rows.some((x) => x.kind === 'yours')) continue;
    const screenIds = new Set();
    const screens = [];
    for (const c of list(r.screens, LIMITS.screens)) {
      const cid = id(c?.id);
      if (!cid || screenIds.has(cid)) continue;
      screenIds.add(cid);
      const name = IMAGE.exec(str(c.image ?? c.file, 140))?.[1] ?? null;
      const image = name && imageFile(root, name);
      screens.push({ id: cid, title: str(c.title, 120), source: yours ? null : sourceOf(c.source), image: image ? name : null, w: image?.w ?? null, h: image?.h ?? null });
    }
    rows.push({ id: rid, kind: yours ? 'yours' : 'app', title: str(r.title, 80) || (yours ? 'Yours' : rid), source: yours ? null : sourceOf(r.source), note: str(r.note, 300), screens });
  }
  // "Yours" first, then the apps in the order the research ranked them.
  rows.sort((a, b) => (b.kind === 'yours') - (a.kind === 'yours'));
  const rowOf = new Map(rows.map((r) => [r.id, r]));
  const stepIds = new Set(steps.map((s) => s.id));
  const at = (v) => (v && rowOf.has(v.row) && stepIds.has(v.step) ? { row: v.row, step: v.step } : null);

  const cells = [];
  for (const c of list(raw.cells, LIMITS.rows * LIMITS.steps)) {
    const where = at(c);
    if (!where || !rowOf.get(where.row).screens.some((x) => x.id === c.screen) || cells.some((x) => x.row === where.row && x.step === where.step && x.screen === c.screen)) continue;
    cells.push({ ...where, screen: c.screen });
  }
  const findings = [];
  for (const f of list(raw.findings, LIMITS.findings)) {
    const fid = fresh(f?.id);
    const text = str(f?.text, 400);
    if (!fid || !text || !at(f)) continue;
    findings.push({ id: fid, text, ...at(f) });
  }
  const arrows = [];
  for (const a of list(raw.arrows, LIMITS.findings)) {
    const to = at(a?.to);
    if (!to || !findings.some((f) => f.id === a.from)) continue;
    arrows.push({ id: id(a.id) ?? `${a.from}-arrow`, from: a.from, to, label: str(a.label, 40) });
  }

  const board = boardWithinLimits({ steps, rows, cells, findings, arrows });
  return {
    title: str(raw.title, 120), about: str(raw.about ?? raw.feature, 120), updated: str(raw.updated, 40) || null,
    question: str(raw.question, 160), takeaway: str(raw.takeaway, 200), legacy: Boolean(raw.legacy),
    ...board,
  };
}

/**
 * A board in PL-197's first shape (groups, cards, arrows, written by PL-196 before PL-212) as the step matrix: each
 * group a row with its screens; the steps are the person's screens in order (or "Step n"), and every row's screens
 * line up by their order, which is all such a board says; a "breaks convention" sticky becomes a finding on the
 * screen its arrow pointed at; what an app does differently becomes its row's note. Patterns, and arrows, are left out.
 */
export function legacyBoard(raw) {
  const groups = (Array.isArray(raw.groups) ? raw.groups : []).filter((g) => id(g?.id));
  const cards = (Array.isArray(raw.cards) ? raw.cards : []).filter((c) => id(c?.id));
  const arrows = Array.isArray(raw.arrows) ? raw.arrows : [];
  const images = (gid) => cards.filter((c) => c.kind === 'image' && c.group === gid);
  const yours = groups.find((g) => g.kind === 'yours');
  const count = Math.min(LIMITS.steps, yours ? images(yours.id).length : Math.max(0, ...groups.map((g) => images(g.id).length)));
  const steps = Array.from({ length: count }, (_, i) => ({ id: `step-${i + 1}`, title: (yours && str(images(yours.id)[i]?.title, 60)) || `Step ${i + 1}` }));
  const rows = groups.map((g) => ({
    id: g.id, kind: g.kind === 'yours' ? 'yours' : 'app', title: g.title ?? g.app, source: g.source,
    note: g.kind === 'yours' ? g.note : cards.find((c) => c.kind === 'sticky' && c.group === g.id)?.text ?? g.note,
    screens: images(g.id).map((c) => ({ id: c.id, title: c.title, image: c.image ?? c.file, source: c.source })),
  }));
  const cellsOut = rows.flatMap((r) => r.screens.slice(0, count).map((s, i) => ({ row: r.id, step: `step-${i + 1}`, screen: s.id })));
  const stepOf = new Map(cellsOut.map((c) => [c.screen, c]));
  const target = (end) => (typeof end === 'string' ? end : end?.card ?? end?.id);
  const findings = cards.filter((c) => c.kind === 'sticky' && (c.group === yours?.id || !c.group) && /break/i.test(c.label ?? '')).flatMap((c) => {
    // Of the screens it pointed at, the first one the board shows a step for.
    const ends = arrows.map((a) => (target(a.from) === c.id ? stepOf.get(target(a.to)) : null)).filter((x) => x && x.row === yours?.id);
    const at = ends.find((x) => Number(x.step.slice(5)) <= BOARD_LIMITS.steps) ?? ends[0];
    return at ? [{ id: c.id, text: c.text, row: at.row, step: at.step }] : [];
  });
  return { title: raw.title, about: raw.about ?? raw.feature, updated: raw.updated, legacy: true, steps, rows, cells: cellsOut, findings, arrows: [] };
}

export const refactorHttpPackage = {
  name: 'refactor',
  routes: [
    {
      method: 'GET',
      path: '/api/projects/:p/features/:f/refactor',
      action: 'read',
      handler({ params }, { projectDirOf, featureOf }) {
        const dir = projectDirOf(params.p);
        const id = featureOf(dir, params.f);
        return { board: readBoard(dir, id) };
      },
    },
    {
      method: 'GET',
      path: '/api/projects/:p/features/:f/refactor/images/:name',
      action: 'read',
      handler({ params, res }, { projectDirOf, featureOf, missing }) {
        const dir = projectDirOf(params.p);
        const id = featureOf(dir, params.f);
        const image = imageFile(refactorDir(dir, id), params.name);
        let data;
        try { data = image && fs.readFileSync(image.file); } catch { data = null; }
        if (!data) throw missing('There is no such image.');
        res.writeHead(200, { 'content-type': image.type, 'content-length': data.length, 'cache-control': 'no-cache', 'content-security-policy': IMAGE_POLICY });
        res.end(data);
      },
    },
  ],
};

export function registerRefactorServer() {
  registerHttpPackage(refactorHttpPackage);
}
