import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';

import { createSessions } from '../../src/server/session.js';
import { useHome } from '../server/helpers.js';
import { VISITOR_ADDRESS, call, join, keyOf, serve } from './helpers.test.js';

const remote = VISITOR_ADDRESS;
const DAY = 24 * 60 * 60_000;
const hashOf = (cookie) => crypto.createHash('sha256').update(cookie.split('=')[1]).digest('base64url');
const seatsIn = (home) => JSON.parse(fs.readFileSync(path.join(home, 'seats.json'), 'utf8'));
const who = async (server, cookie, from) => {
  const { status, json } = await call(server, 'GET', '/api/me', { cookie, remote: from });
  return status === 200 ? [json.name, json.seat] : status;
};

/** Makes an entry look as if it had last been seen `days` ago. */
function age(home, part, cookie, days) {
  const seats = seatsIn(home);
  seats[part][hashOf(cookie)].seen = Date.now() - days * DAY;
  fs.writeFileSync(path.join(home, 'seats.json'), JSON.stringify(seats));
}

test('a seat the owner chose in a browser survives a restart, and the file holds no cookie', async (t) => {
  const home = useHome(t);
  const first = await serve(t);
  const one = (await call(first, 'GET', '/api/me')).cookie;
  const two = (await call(first, 'GET', '/api/me')).cookie;
  await call(first, 'POST', '/api/me', { cookie: one, body: { name: 'Pia', seat: 'product' } });
  const text = fs.readFileSync(path.join(home, 'seats.json'), 'utf8');
  assert.ok(!text.includes(one.split('=')[1]));
  assert.deepEqual(Object.keys(seatsIn(home).owner), [hashOf(one)], 'a browser that never chose is not kept');
  await first.close();

  const second = await serve(t);
  assert.deepEqual(await who(second, one), ['Pia', 'product']);
  assert.equal((await who(second, two))[1], 'owner');
  assert.equal((await who(second, `playout_owner=${hashOf(one)}`))[1], 'owner', 'what the file holds takes no seat');
});

test('a restart signs a visitor out, the new link gives their seat back, and neither key nor cookie is written', async (t) => {
  const home = useHome(t);
  const first = await serve(t, { share: true });
  const key = keyOf(first);
  const cookie = await join(first, { name: 'Vera', seat: 'engineering' });
  await call(first, 'POST', '/api/me', { remote, cookie, body: { name: 'Vee', seat: 'product' } });
  const [{ id }] = (await call(first, 'GET', '/api/share')).json.seats;
  await call(first, 'GET', `/api/me?key=${key}`, { remote }); // opened the link, never joined
  const text = fs.readFileSync(path.join(home, 'seats.json'), 'utf8');
  for (const secret of [key, cookie.split('=')[1]]) assert.ok(!text.includes(secret));
  assert.deepEqual(Object.keys(seatsIn(home).visitors), [hashOf(cookie)]);
  await first.close();

  // Without --share nobody is let in, and the seat waits.
  const alone = await serve(t);
  assert.equal(await who(alone, cookie, remote), 401);
  assert.deepEqual((await call(alone, 'GET', '/api/share')).json.seats, []);
  await alone.close();

  const second = await serve(t, { share: true });
  assert.notEqual(keyOf(second), key);
  assert.equal(await who(second, cookie, remote), 401, 'the cookie from before opens nothing alone');
  assert.equal((await call(second, 'GET', `/api/me?key=${key}`, { remote, cookie })).status, 401, 'nor with the old key');
  assert.deepEqual((await call(second, 'GET', '/api/share')).json.seats, []);

  const back = await call(second, 'GET', `/api/me?key=${keyOf(second)}`, { remote, cookie });
  assert.deepEqual([back.json.name, back.json.seat], ['Vee', 'product']);
  assert.notEqual(back.cookie, cookie);
  assert.deepEqual(await who(second, back.cookie, remote), ['Vee', 'product']);
  assert.deepEqual((await call(second, 'GET', '/api/share')).json.seats, [{ id, name: 'Vee', seat: 'product' }]);
  assert.equal(await who(second, cookie, remote), 401, 'the old cookie is worth nothing afterwards');
  assert.deepEqual(Object.keys(seatsIn(home).visitors), [hashOf(back.cookie)]);
  for (const secret of [keyOf(second), back.cookie.split('=')[1]]) assert.ok(!fs.readFileSync(path.join(home, 'seats.json'), 'utf8').includes(secret));
  assert.equal((await call(second, 'GET', `/api/me?key=${keyOf(second)}`, { remote, cookie: `playout_session=${hashOf(cookie)}` })).json.name, null, 'what the file holds takes no seat');
});

test('a visitor who is removed, signs in again or sees sharing end is not remembered', async (t) => {
  const home = useHome(t);
  const first = await serve(t, { share: true });
  const gone = await join(first, { name: 'Gus', seat: 'product' });
  const [{ id }] = (await call(first, 'GET', '/api/share')).json.seats;
  const { url } = (await call(first, 'POST', '/api/share', { body: { remove: id } })).json;
  const sit = (seat, cookie) => call(first, 'POST', '/api/join', { remote, cookie, body: { key: new URL(url).searchParams.get('key'), name: 'Vera', seat } });
  const before = (await sit('engineering')).cookie; // removing changed the key
  const again = (await sit('product', before)).cookie;
  assert.deepEqual(Object.keys(seatsIn(home).visitors), [hashOf(again)]);
  await first.close();

  const second = await serve(t, { share: true });
  for (const cookie of [gone, before]) assert.equal(await who(second, cookie, remote), 401);
  await call(second, 'POST', '/api/share', { body: { on: false } });
  assert.deepEqual(seatsIn(home).visitors, {});
  await second.close();

  const third = await serve(t, { share: true });
  assert.equal(await who(third, again, remote), 401);
});

test('a seat not seen for 30 days is forgotten, and one in use stays', async (t) => {
  const home = useHome(t);
  const first = await serve(t, { share: true });
  const owners = [];
  for (const name of ['Old', 'New']) {
    const { cookie } = await call(first, 'GET', '/api/me');
    await call(first, 'POST', '/api/me', { cookie, body: { name, seat: 'product' } });
    owners.push(cookie);
  }
  const visitors = [await join(first, { name: 'Gone', seat: 'product' }), await join(first, { name: 'Here', seat: 'product' })];
  await first.close();
  age(home, 'owner', owners[0], 31);
  age(home, 'owner', owners[1], 29);
  age(home, 'visitors', visitors[0], 31);
  age(home, 'visitors', visitors[1], 29);

  const second = await serve(t, { share: true });
  assert.deepEqual(Object.keys(seatsIn(home).owner), [hashOf(owners[1])]);
  assert.deepEqual(Object.keys(seatsIn(home).visitors), [hashOf(visitors[1])]);
  assert.equal((await who(second, owners[0]))[1], 'owner');
  assert.deepEqual(await who(second, owners[1]), ['New', 'product']);
  const withKey = (cookie) => call(second, 'GET', `/api/me?key=${keyOf(second)}`, { remote, cookie });
  assert.equal((await withKey(visitors[0])).json.name, null, 'a forgotten seat does not come back with the key');
  const here = await withKey(visitors[1]);
  assert.deepEqual([here.json.name, here.json.seat], ['Here', 'product']);
  for (const [part, cookie] of [['owner', owners[1]], ['visitors', here.cookie]]) {
    assert.ok(Date.now() - seatsIn(home)[part][hashOf(cookie)].seen < DAY, `${part}: noted as seen`);
  }
});

test('a server that runs on forgets a seat nobody used for 30 days', (t) => {
  useHome(t);
  t.mock.timers.enable({ apis: ['Date'], now: Date.parse('2026-12-03T10:00:00Z') });
  const sessions = createSessions({ share: true });
  const local = { address: '127.0.0.1' };
  const opened = sessions.identify({ ...local, headers: {} });
  const owner = { ...local, headers: { cookie: opened.setCookie.split(';')[0] } };
  sessions.rename(sessions.identify(owner), { name: 'Pia', seat: 'product' });
  const joined = sessions.join({ key: sessions.key, name: 'Vera', seat: 'product' }, {});
  const visitor = { address: VISITOR_ADDRESS, headers: { cookie: joined.setCookie.split(';')[0] } };

  t.mock.timers.setTime(Date.parse('2026-12-23T10:00:00Z'));
  assert.equal(sessions.identify(owner).name, 'Pia');
  t.mock.timers.setTime(Date.parse('2027-01-12T10:00:00Z')); // 20 days after the owner was seen, 40 after the visitor
  assert.equal(sessions.identify(owner).name, 'Pia');
  assert.equal(sessions.identify(visitor).role, 'anyone');
  assert.deepEqual(sessions.seats(), []);
});

test('a damaged file of seats does not stop the server', async (t) => {
  const home = useHome(t);
  fs.writeFileSync(path.join(home, 'seats.json'), '{ not json');
  const server = await serve(t);
  const { cookie } = await call(server, 'GET', '/api/me');
  assert.equal((await call(server, 'POST', '/api/me', { cookie, body: { name: 'Pia', seat: 'product' } })).status, 200);
  assert.deepEqual(await who(server, cookie), ['Pia', 'product']);
  assert.equal(seatsIn(home).owner[hashOf(cookie)].name, 'Pia');
});

test('the Owner seat is kept for the owner\'s browser, and a visitor\'s entry that names it is dropped on restart (PL-612)', async (t) => {
  const home = useHome(t);
  const first = await serve(t, { share: true });
  const { cookie: mine } = await call(first, 'GET', '/api/me');
  await call(first, 'POST', '/api/me', { cookie: mine, body: { name: 'Sole', seat: 'owner' } });
  const visitor = await join(first, { name: 'Vera', seat: 'product' });
  await first.close();
  const seats = seatsIn(home);
  seats.visitors[hashOf(visitor)].seat = 'owner';
  fs.writeFileSync(path.join(home, 'seats.json'), JSON.stringify(seats));

  const second = await serve(t, { share: true });
  assert.deepEqual(await who(second, mine), ['Sole', 'owner']);
  assert.deepEqual(seatsIn(home).visitors, {});
  const back = await call(second, 'GET', `/api/me?key=${keyOf(second)}`, { remote, cookie: visitor });
  assert.notEqual(back.json.seat, 'owner');
  assert.equal(back.json.owner, false);
});
