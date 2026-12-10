// Who is asking: the owner at this machine, or a visitor on a shared server. The seats people chose are kept
// in the home folder; the access key and who has only opened the link live in memory. A restart signs every
// visitor out: the new link gives each their seat back.
import { OWNER, holds } from '../core/seats.js';
import crypto from 'node:crypto';
import os from 'node:os';
import path from 'node:path';

import { playoutHome, readJson, readText, writeJson } from './store.js';

/** An answer that is not a success: the status, one sentence for the person, and `fields` a page can act on. */
export class HttpError extends Error {
  constructor(status, message, fields) {
    super(message);
    this.status = status;
    this.fields = fields;
  }
}

/**
 * The one table of who may do what. The value is the least a request needs:
 *   'anyone'   nothing
 *   'key'      the share key, or the session it opened
 *   'visitor'  a session with a name and a seat
 *   'owner'    to come from this machine
 * An action that is not listed needs the owner.
 */
export const PERMISSIONS = {
  join: 'anyone',
  'app.load': 'anyone', // the app's own files hold nothing of a project, and its signed-out screen has to show
  'me.read': 'key',
  'me.write': 'visitor',
  'me.agent': 'owner', // the agent the owner asks for help, saved on this machine
  read: 'visitor', // projects, features, their files, jobs, events
  op: 'visitor', // comment, back, choose: record.js then rules by seat
  ask: 'visitor',
  draft: 'visitor',
  estimate: 'visitor', // the price of an answer in own words, as a draft prices a version
  'job.stop': 'visitor', // a visitor only the jobs they started
  'op.order-state': 'owner',
  'project.add': 'owner',
  'project.write': 'owner',
  setup: 'owner',
  'setup.apply': 'owner',
  'feature.add': 'owner',
  run: 'owner',
  build: 'owner',
  review: 'owner',
  export: 'owner',
  share: 'owner', // seeing the seats, removing one, ending sharing
  'profile.scan': 'owner',
  'profile.apply': 'owner',
  'profile.export': 'owner',
  'playbook.apply': 'owner',
  'playbook.import': 'owner',
  'kit.write': 'owner',
  'template.read': 'owner',
  'outside.submit': 'anyone', // reports and updates from another machine: the handler checks the access key (submissions.js)
  'backlog.build': 'anyone', // builds from the phone: the handler checks the access key on each request and records each refusal
};

const RANK = { anyone: 0, key: 1, visitor: 2, owner: 3 };

export const may = (role, action) => RANK[role] >= RANK[PERMISSIONS[action] ?? 'owner'];

/** Enforces machine-owner authority inside mixed routes or package handlers. */
export function requireOwner(person, message = 'Only the person running Playout can do that.') {
  if (person?.role !== 'owner') throw new HttpError(403, message);
}

/** Enforces seat membership inside package handlers. */
export function requireSeat(person, seats, message) {
  if (!holds(person?.seat, seats)) throw new HttpError(403, message ?? `Only ${seats.join(' or ')} can do that.`);
}

const FORBIDDEN_PATH_PARAMS = new Set(['path', 'file', 'filepath', 'dir', 'directory', 'root', 'fspath', 'folder']);

/** Rejects filesystem path parameters or traversal values on new read-projection routes. */
export function assertSafeReadQuery(query) {
  if (!query) return;
  for (const [key, value] of query.entries()) {
    if (FORBIDDEN_PATH_PARAMS.has(key.toLowerCase())) {
      throw new HttpError(400, 'Filesystem paths are not accepted by this route.');
    }
    if (typeof value === 'string' && (/(?:^|[\\/])\.\.(?:[\\/]|$)/.test(value) || /^[A-Za-z]:[\\/]/.test(value) || value.startsWith('/') || value.includes('\\'))) {
      throw new HttpError(400, 'Filesystem paths are not accepted by this route.');
    }
  }
}

// Owner (PL-612) is only ever the machine owner's: a shared link cannot pick it.
const OWNER_SEATS = ['product', 'engineering', 'lead', OWNER];
const VISITOR_SEATS = ['product', 'engineering'];
const COOKIE = 'playout_session';
const OWNER_COOKIE = 'playout_owner'; // which of the owner's browsers is asking
const MAX_SESSIONS = 200;
const DAY = 24 * 60 * 60_000;
const SEAT_KEPT_MS = 30 * DAY; // since it was last seen
// A request carrying one of these was passed on by a proxy: whoever sent it is not at this machine.
const FORWARDED = ['forwarded', 'x-forwarded-for', 'x-forwarded-host', 'x-real-ip'];

export const isLoopback = (address) => address === '::1' || /^(::ffff:)?127(\.\d{1,3}){3}$/.test(address ?? '');

/** Whether a Host header names this machine and this port. Anything else may be a rebound DNS name. */
export function isLocalHost(host, port) {
  const match = /^(?:localhost|127\.0\.0\.1|\[::1\])(?::(\d+))?$/i.exec(host ?? '');
  return Boolean(match) && Number(match[1] ?? 80) === port;
}

const digest = (text) => crypto.createHash('sha256').update(text).digest();

/** Compares two keys in constant time. */
export function sameKey(expected, given) {
  if (typeof expected !== 'string' || typeof given !== 'string' || !expected || !given) return false;
  return crypto.timingSafeEqual(digest(expected), digest(given));
}

const random = (bytes) => crypto.randomBytes(bytes).toString('base64url');

function systemName() {
  try {
    return os.userInfo().username || 'owner';
  } catch {
    return 'owner';
  }
}

/** The name and seat a body asks for, checked. */
function identity(body, seats) {
  const name = typeof body.name === 'string' ? body.name.trim() : '';
  if (!name || name.length > 60 || /\p{Cc}/u.test(name)) throw new HttpError(400, 'Give a name of 1 to 60 characters on one line.');
  if (!seats.includes(body.seat)) throw new HttpError(400, `Pick a seat: ${seats.join(', ')}.`);
  return { name, seat: body.seat };
}

function cookieOf(headers, wanted) {
  for (const part of String(headers.cookie ?? '').split(';')) {
    const [name, value] = part.trim().split('=');
    if (name === wanted) return value;
  }
  return undefined;
}

const cookieFor = (name, value) => `${name}=${value}; HttpOnly; SameSite=Lax; Path=/`;

// ---------- the seats on disk ----------
// A seat is filed under a hash of the cookie that holds it. Neither a cookie nor the access key is ever written,
// so reading the file gives nobody a seat.

const seatsFile = () => path.join(playoutHome(), 'seats.json');
const hashOf = (cookie) => digest(cookie).toString('base64url');

/** `{ owner, visitors }`, each by cookie hash, without what has not been seen for too long. */
function readSeats() {
  let saved = {};
  try {
    saved = readJson(seatsFile(), {});
  } catch {
    // a damaged file: everyone chooses again
  }
  const kept = (entries, seats) => Object.fromEntries(Object.entries(entries ?? {})
    .filter(([, e]) => typeof e?.name === 'string' && seats.includes(e.seat) && Date.now() - e.seen <= SEAT_KEPT_MS));
  return { owner: kept(saved?.owner, OWNER_SEATS), visitors: kept(saved?.visitors, VISITOR_SEATS) };
}

/** Makes one change to the file as it is now, so that another server on the same home loses nothing. */
function changeSeats(change) {
  try {
    const seats = readSeats();
    change(seats);
    writeJson(seatsFile(), seats);
  } catch {
    // a seat that cannot be written still holds until this server stops
  }
}

export function createSessions({ share }) {
  let on = Boolean(share);
  let key = on ? random(16) : null;
  if (readText(seatsFile()) !== null) changeSeats(() => {}); // forgets the old ones
  const saved = readSeats();
  const sessions = new Map(); // cookie hash → session
  // The seats visitors had before this server started. The key is new on every start, so a cookie from before
  // opens nothing alone: with the current key it gives its holder their name, seat and id back.
  const waiting = new Map(Object.entries(saved.visitors));
  // One owner, who may sit differently in each browser. A browser that never chose sits as the system's user, in the
  // Owner seat, so one person alone never waits for a second (PL-612).
  const owner = { role: 'owner', id: 'owner', name: systemName(), seat: OWNER };
  const chosen = new Map(Object.entries(saved.owner)); // hash of an owner's browser → { name, seat, seen }
  const ownerIn = (browser) => {
    const { name, seat } = chosen.get(browser) ?? owner;
    return { ...owner, name, seat, browser, identity: `owner:${browser}` };
  };

  const personOf = (s) => ({ role: s.joined ? 'visitor' : 'key', id: s.id, name: s.name, seat: s.seat, identity: `visitor:${s.id}` });
  const joined = () => [...sessions.values()].filter((s) => s.joined);

  const keepVisitor = (hash, { id, name, seat, seen }) => changeSeats((all) => (all.visitors[hash] = { id, name, seat, seen }));

  function forgetVisitor(hash) {
    if (sessions.get(hash)?.joined || waiting.delete(hash)) changeSeats((all) => delete all.visitors[hash]);
    sessions.delete(hash);
  }

  /** The entry under a hash, noted as seen once a day; nothing when it has not been seen for too long. */
  function use(entries, part, hash) {
    const entry = entries.get(hash);
    const idle = Date.now() - entry?.seen; // not a number for no entry, and for a link opened but not joined
    if (idle > SEAT_KEPT_MS) {
      entries.delete(hash);
      changeSeats((all) => delete all[part][hash]);
      return undefined;
    }
    if (idle > DAY) {
      entry.seen = Date.now();
      changeSeats((all) => all[part][hash] && (all[part][hash].seen = entry.seen));
    }
    return entry;
  }

  function open(fields) {
    if (sessions.size >= MAX_SESSIONS) {
      const [oldest] = [...sessions].find(([, s]) => !s.joined) ?? [...sessions][0];
      forgetVisitor(oldest);
    }
    const token = random(18);
    const session = { id: random(6), name: null, seat: null, joined: false, ...fields };
    sessions.set(hashOf(token), session);
    if (session.joined) keepVisitor(hashOf(token), session);
    return { person: personOf(session), setCookie: cookieFor(COOKIE, token) };
  }

  return {
    get on() {
      return on;
    },
    get key() {
      return key;
    },

    /** @returns the person asking, with `setCookie` when the request's key opened a new session */
    identify({ address, headers, key: given }) {
      if (isLoopback(address) && !FORWARDED.some((name) => headers[name] !== undefined)) {
        const known = cookieOf(headers, OWNER_COOKIE);
        if (known) {
          use(chosen, 'owner', hashOf(known));
          return ownerIn(hashOf(known));
        }
        const browser = random(12);
        return { ...ownerIn(hashOf(browser)), setCookie: cookieFor(OWNER_COOKIE, browser) };
      }
      if (on) {
        const token = cookieOf(headers, COOKIE);
        const session = token && use(sessions, 'visitors', hashOf(token));
        if (session) return personOf(session);
        if (sameKey(key, given)) {
          // A seat from before the restart moves to a new cookie, so the old one is worth nothing afterwards.
          const kept = token && waiting.get(hashOf(token));
          if (kept) forgetVisitor(hashOf(token));
          const { person, setCookie } = open(kept ? { ...kept, joined: true, seen: Date.now() } : {});
          return { ...person, setCookie };
        }
      }
      return { role: 'anyone' };
    },

    join(body, headers) {
      if (!on) throw new HttpError(403, 'Sharing is off.');
      if (!sameKey(key, body.key)) throw new HttpError(401, 'That access key is not right. Ask for the current link.');
      const who = identity(body, VISITOR_SEATS);
      // A new session id on every sign-in, so a cookie planted beforehand is worth nothing.
      const before = cookieOf(headers, COOKIE);
      if (before) forgetVisitor(hashOf(before));
      return open({ ...who, joined: true, seen: Date.now() });
    },

    /** Changes the name and seat of a visitor, or of the owner in the browser they are asking from. */
    rename(person, body) {
      if (person.role === 'owner') {
        const entry = { ...identity(body, OWNER_SEATS), seen: Date.now() };
        chosen.delete(person.browser);
        chosen.set(person.browser, entry);
        const dropped = chosen.size > MAX_SESSIONS ? chosen.keys().next().value : null;
        chosen.delete(dropped);
        changeSeats((all) => {
          all.owner[person.browser] = entry;
          delete all.owner[dropped];
        });
        return ownerIn(person.browser);
      }
      const [hash, session] = [...sessions].find(([, s]) => s.id === person.id);
      Object.assign(session, identity(body, VISITOR_SEATS), { seen: Date.now() });
      if (session.joined) keepVisitor(hash, session);
      return personOf(session);
    },

    /** The name and seat behind a person id (and, for the owner, a browser), or null when they are gone. */
    describe(id, browser) {
      if (id === owner.id) {
        const { name, seat } = ownerIn(browser);
        return { name, seat };
      }
      const session = joined().find((s) => s.id === id);
      return session ? { name: session.name, seat: session.seat } : null;
    },

    seats: () => joined().map(({ id, name, seat }) => ({ id, name, seat })),

    /** Signs one visitor out and changes the key, so their link no longer opens anything. */
    remove(id) {
      const found = [...sessions].find(([, s]) => s.joined && s.id === id);
      if (!found) return false;
      forgetVisitor(found[0]);
      for (const [hash, s] of sessions) if (!s.joined) sessions.delete(hash);
      key = random(16);
      return true;
    },

    /** Ends sharing: every visitor is signed out and their seats are forgotten. */
    stop() {
      on = false;
      key = null;
      sessions.clear();
      waiting.clear();
      changeSeats((all) => (all.visitors = {}));
    },
  };
}
