// Who is asking: the owner at this machine, or a visitor on a shared server. All of it lives in memory.
import crypto from 'node:crypto';
import os from 'node:os';

/** An answer that is not a success: the status, and one sentence for the person. */
export class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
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
  read: 'visitor', // projects, features, their files, jobs, events
  op: 'visitor', // comment, back, choose: record.js then rules by seat
  ask: 'visitor',
  draft: 'visitor',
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
};

const RANK = { anyone: 0, key: 1, visitor: 2, owner: 3 };

export const may = (role, action) => RANK[role] >= RANK[PERMISSIONS[action] ?? 'owner'];

const OWNER_SEATS = ['product', 'engineering', 'lead'];
const VISITOR_SEATS = ['product', 'engineering'];
const COOKIE = 'playout_session';
const OWNER_COOKIE = 'playout_owner'; // which of the owner's browsers is asking
const MAX_SESSIONS = 200;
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

export function createSessions({ share }) {
  let on = Boolean(share);
  let key = on ? random(16) : null;
  const sessions = new Map(); // cookie value → session
  // One owner, who may sit differently in each browser. A browser that never chose sits as the system's user, in lead.
  const owner = { role: 'owner', id: 'owner', name: systemName(), seat: 'lead' };
  const chosen = new Map(); // owner's browser → { name, seat }
  const ownerIn = (browser) => ({ ...owner, ...chosen.get(browser), browser });

  const personOf = (s) => ({ role: s.joined ? 'visitor' : 'key', id: s.id, name: s.name, seat: s.seat });
  const joined = () => [...sessions.values()].filter((s) => s.joined);

  function open(fields) {
    if (sessions.size >= MAX_SESSIONS) {
      const [token] = [...sessions].find(([, s]) => !s.joined) ?? [...sessions][0];
      sessions.delete(token);
    }
    const token = random(18);
    const session = { id: random(6), name: null, seat: null, joined: false, ...fields };
    sessions.set(token, session);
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
        if (known) return ownerIn(known);
        const browser = random(12);
        return { ...ownerIn(browser), setCookie: cookieFor(OWNER_COOKIE, browser) };
      }
      if (on) {
        const session = sessions.get(cookieOf(headers, COOKIE));
        if (session) return personOf(session);
        if (sameKey(key, given)) {
          const { person, setCookie } = open({});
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
      sessions.delete(cookieOf(headers, COOKIE));
      return open({ ...who, joined: true });
    },

    /** Changes the name and seat of a visitor, or of the owner in the browser they are asking from. */
    rename(person, body) {
      if (person.role === 'owner') {
        const who = identity(body, OWNER_SEATS);
        chosen.delete(person.browser);
        chosen.set(person.browser, who);
        if (chosen.size > MAX_SESSIONS) chosen.delete(chosen.keys().next().value);
        return ownerIn(person.browser);
      }
      const session = [...sessions.values()].find((s) => s.id === person.id);
      Object.assign(session, identity(body, VISITOR_SEATS));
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
      sessions.delete(found[0]);
      for (const [token, s] of sessions) if (!s.joined) sessions.delete(token);
      key = random(16);
      return true;
    },

    stop() {
      on = false;
      key = null;
      sessions.clear();
    },
  };
}
