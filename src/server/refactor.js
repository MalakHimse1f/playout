// The refactor board's reads (PL-197): what the refactor research (PL-196) wrote under
// .playout/features/<id>/refactor/, read-only. The file's shape is in docs/REPOSITORY-FORMAT.md, section 5.
//
//   GET /api/projects/:p/features/:f/refactor                 the board: groups, cards, arrows, each image's size
//   GET /api/projects/:p/features/:f/refactor/images/:name    one image, as a raster file and nothing else
//
// The board is data: Playout lays it out (src/web/js/board/layout.js). Images are PNG, JPEG, GIF or WebP files from
// refactor/images/, checked by their bytes and served with a policy that lets nothing in them run. SVG is refused:
// opened on its own it is a page.
import fs from 'node:fs';
import path from 'node:path';

import { inside } from './concepts.js';
import { registerHttpPackage } from './http.js';
import { featureDir } from './store.js';

export const refactorDir = (projectDir, featureId) => path.join(featureDir(projectDir, featureId), 'refactor');

const ID = /^[a-z0-9][a-z0-9_-]{0,63}$/i;
const IMAGE = /^images\/([a-z0-9][a-z0-9._-]{0,119})$/i;
const NAME = /^[a-z0-9][a-z0-9._-]{0,119}$/i;
const IMAGE_TYPES = { '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.gif': 'image/gif', '.webp': 'image/webp' };
const SIDES = ['top', 'right', 'bottom', 'left', 'auto'];
const LIMITS = { groups: 12, cards: 160, arrows: 120 };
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

/** An arrow end: a card or group id and the side it leaves or meets ("auto" picks the side that faces the other end). */
function endOf(v) {
  if (typeof v === 'string') v = { card: v };
  if (!v || typeof v !== 'object') return null;
  const target = id(v.card ?? v.group ?? v.id);
  if (!target) return null;
  return { id: target, side: SIDES.includes(v.side) ? v.side : 'auto' };
}

/**
 * board.json as the page draws it: unknown fields dropped, text cut to length, ids checked, every image's size read
 * from its file, and every arrow whose ends are not on the board left out. Null when there is no readable board.
 */
export function readBoard(dir, featureId) {
  const root = refactorDir(dir, featureId);
  const file = inside(root, path.join(root, 'board.json'));
  let raw;
  try { raw = file && JSON.parse(fs.readFileSync(file, 'utf8')); } catch { raw = null; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;

  const seen = new Set();
  const fresh = (v) => { const ok = id(v); if (!ok || seen.has(ok)) return null; seen.add(ok); return ok; };

  const groups = [];
  for (const g of Array.isArray(raw.groups) ? raw.groups.slice(0, LIMITS.groups) : []) {
    const gid = fresh(g?.id);
    if (!gid) continue;
    const yours = g.kind === 'yours';
    groups.push({ id: gid, kind: yours ? 'yours' : 'app', title: str(g.title ?? g.app, 80) || (yours ? 'Yours' : gid), source: yours ? null : sourceOf(g.source), note: str(g.note, 200) });
  }
  // "Yours" first, then the apps in the order the research wrote them.
  groups.sort((a, b) => (b.kind === 'yours') - (a.kind === 'yours'));
  const groupIds = new Set(groups.map((g) => g.id));

  const cards = [];
  for (const c of Array.isArray(raw.cards) ? raw.cards.slice(0, LIMITS.cards) : []) {
    const cid = fresh(c?.id);
    if (!cid) continue;
    const group = groupIds.has(c.group) ? c.group : null;
    const base = { id: cid, group };
    if (c.kind === 'image') {
      const name = IMAGE.exec(str(c.image ?? c.file, 140))?.[1] ?? null;
      const image = name && imageFile(root, name);
      cards.push({ ...base, kind: 'image', title: str(c.title, 120), app: str(c.app, 80), source: sourceOf(c.source), image: image ? name : null, w: image?.w ?? null, h: image?.h ?? null });
    } else if (c.kind === 'sticky') {
      const text = str(c.text, 400);
      if (text) cards.push({ ...base, kind: 'sticky', label: str(c.label, 40), text });
    } else if (c.kind === 'text') {
      const title = str(c.title, 120), text = str(c.text, 600);
      if (title || text) cards.push({ ...base, kind: 'text', title, text });
    }
  }

  const onBoard = new Set([...groupIds, ...cards.map((c) => c.id)]);
  const arrows = [];
  for (const a of Array.isArray(raw.arrows) ? raw.arrows.slice(0, LIMITS.arrows) : []) {
    const from = endOf(a?.from), to = endOf(a?.to);
    if (!from || !to || from.id === to.id || !onBoard.has(from.id) || !onBoard.has(to.id)) continue;
    arrows.push({ id: id(a.id) ?? `${from.id}-${to.id}`, from, to, label: str(a.label, 80) });
  }

  return { title: str(raw.title, 120), about: str(raw.about ?? raw.feature, 120), updated: str(raw.updated, 40) || null, groups, cards, arrows };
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
