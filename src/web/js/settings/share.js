// Sharing (spec 17.5), in the top bar. The owner sees the link, who joined, and how to end it.
// A visitor sees where they are and what they may do.

import { ApiError } from '../api.js';
import { actions, getState, select } from '../state.js';
import { clear, h, icon, initials, plural, popover, seatName, toast } from '../ui.js';
import { copyText } from './parts.js';

const START = 'playout serve --share';
const START_CHECKOUT = 'node bin/playout.js serve --share';

// The two share routes are the only ones api.js does not have.
async function call(body) {
  let res;
  try {
    res = await fetch('/api/share', {
      method: body ? 'POST' : 'GET',
      headers: body ? { 'content-type': 'application/json', accept: 'application/json' } : { accept: 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
      credentials: 'same-origin',
    });
  } catch {
    throw new ApiError('Playout is not answering. Check that it is still running.', 0);
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw new ApiError(data?.error ?? `The server answered ${res.status}.`, res.status, data);
  return data;
}

export const VISITOR_CAN = [
  'Read every project on this Playout, with its features, specs and files.',
  'Comment, back a version, and choose where their seat allows it.',
  'Ask questions and ask for drafts. Both run an agent on the owner’s subscriptions.',
];
export const VISITOR_CANNOT = [
  'Add projects or features, or change settings and the two files.',
  'Start research, layout, plan, build or review runs, or export.',
  'Stop anyone else’s run, or manage sharing.',
];

/** The two lists, as the owner and the visitor both read them. */
export const rights = (who = 'A visitor') => h('div.sh-rights',
  h('div', h('b', `${who} can`), h('ul', VISITOR_CAN.map((line) => h('li', line)))),
  h('div', h('b', `${who} cannot`), h('ul.no', VISITOR_CANNOT.map((line) => h('li', line)))));

function command(text, label) {
  return h('div.sh-code', h('code', text), h('button.btn.sm', {
    type: 'button', attrs: { 'aria-label': label },
    onclick: async () => toast(await copyText(text) ? 'Copied' : 'Select the text and copy it.', { quiet: true }),
  }, 'Copy'));
}

/** The top bar button. `cleanups` takes what has to stop when the bar goes. */
export function shareButton(cleanups) {
  const label = h('span', 'Share');
  const n = h('i.sh-n', { hidden: true });
  const btn = h('button.btn.sm.quiet.sh-btn', { type: 'button', attrs: { 'aria-haspopup': 'dialog' }, onclick: () => openShare(btn) }, icon('people'), label, n);
  cleanups.push(select((s) => [s.me?.owner, s.me?.share?.on, s.people], () => {
    const { me, people } = getState();
    btn.hidden = !me || (me.owner === false && !me.name);
    const visitor = me?.owner === false;
    label.textContent = visitor ? 'Visitor' : me?.share?.on ? 'Shared' : 'Share';
    btn.title = visitor ? 'You are a visitor here. See what you may do' : me?.share?.on ? 'Sharing is on. The link, who joined, and how to end it' : 'Let others in on your network';
    const others = me?.share?.on && !visitor ? people?.length ?? 0 : 0;
    n.hidden = !others;
    n.textContent = String(others);
  }));
  return btn;
}

export function openShare(anchor) {
  let timer = null;
  popover(anchor, () => {
    const box = h('div.sh');
    const me = getState().me;
    if (me?.owner === false) { paintVisitor(box, me); return box; }
    let data = null;
    let asking = null; // 'off' or the id of the seat being removed
    let changed = false;
    let busy = false;
    let error = null;

    const load = async () => {
      if (busy) return;
      try {
        const next = await call();
        const same = data && JSON.stringify(next) === JSON.stringify(data) && !error;
        data = next;
        error = null;
        if (!same) paint();
      } catch (e) {
        error = e.message;
        paint();
      }
    };

    const change = async (body, said) => {
      busy = true;
      paint();
      try {
        const before = data?.url;
        data = await call(body);
        changed = Boolean(data.on && before !== data.url);
        asking = null;
        error = null;
        toast(said);
        actions.boot(); // the link and the on/off state are also shown elsewhere
      } catch (e) {
        error = e.message;
      }
      busy = false;
      paint();
    };

    const sure = (text, yes, no, run) => h('div.sh-sure', { attrs: { role: 'alert' } },
      h('p', text),
      h('div.acts',
        h('button.btn.sm', { type: 'button', disabled: busy, onclick: () => { asking = null; paint(); box.querySelector('button')?.focus(); } }, no),
        h(`button.btn.sm.pri${busy ? '.busy' : ''}`, { type: 'button', disabled: busy, onclick: run }, yes)));

    function paint() {
      const had = box.contains(document.activeElement) ? document.activeElement.dataset.k : null;
      if (!data) {
        clear(box, error
          ? [h('div.pop-h', h('b', 'Share'), error), h('div.sh-b', h('button.btn.sm', { type: 'button', onclick: load }, 'Try again'))]
          : h('div.pop-h', h('b', 'Share'), 'Looking'));
      } else if (!data.on) {
        clear(box,
          h('div.pop-h', h('b', 'Sharing is off'), 'Only this computer can open this Playout.'),
          h('div.sh-b',
            error ? h('p.sh-err', error) : null,
            h('p', 'To let others in, stop Playout and start it again with:'),
            command(START, 'Copy the command'),
            h('p.sh-small', 'From a checkout: ', h('code', START_CHECKOUT)),
            h('p.sh-small', 'It is chosen at start because sharing opens a port on your local network. The terminal then prints the link, and it appears here.'),
            rights()));
      } else {
        const seats = data.seats ?? [];
        clear(box,
          h('div.pop-h', h('b', 'Sharing is on'), 'Anyone on your network who has this link can join.'),
          h('div.sh-b',
            error ? h('p.sh-err', { attrs: { role: 'alert' } }, error) : null,
            h('div.sh-link',
              h('input.in.mono', { value: data.url, readOnly: true, data: { k: 'sh-url' }, attrs: { 'aria-label': 'The link to send' }, onfocus: (e) => e.target.select() }),
              h('button.btn.sm.pri', { type: 'button', data: { k: 'sh-copy' }, onclick: async () => toast(await copyText(data.url) ? 'Link copied' : 'Select the link and copy it.', { quiet: true }) }, 'Copy link')),
            changed ? h('p.sh-small.sh-new', 'The link changed. People already here stay. Send the new one to anyone who still has to join.') : null,
            h('div.sh-h', h('b', 'Joined'), h('span', seats.length ? plural(seats.length, 'person', 'people') : 'Nobody yet')),
            seats.length ? h('ul.sh-seats', seats.map((s) => h('li',
              h('div.sh-seat',
                h(`i.av${s.seat === 'product' ? '.f' : ''}`, initials(s.name)),
                h('span', h('strong', { title: s.name }, s.name), h('em', seatName(s.seat))),
                asking === s.id ? null : h('button.btn.sm.quiet', { type: 'button', data: { k: `sh-rm-${s.id}` }, attrs: { 'aria-label': `Remove ${s.name}` }, onclick: () => { asking = s.id; paint(); box.querySelector('.sh-sure .btn')?.focus(); } }, 'Remove')),
              asking === s.id ? sure(`${s.name} is signed out and their runs stop. The link changes.`, 'Remove', 'Keep', () => change({ remove: s.id }, `${s.name} was removed`)) : null))) : null,
            asking === 'off'
              ? sure('Everyone is signed out and their runs stop. Sharing comes back only when you start Playout with --share again.', 'Turn sharing off', 'Keep it on', () => change({ on: false }, 'Sharing is off'))
              : h('button.btn.sm.sh-off', { type: 'button', data: { k: 'sh-off' }, onclick: () => { asking = 'off'; paint(); box.querySelector('.sh-sure .btn')?.focus(); } }, 'Turn sharing off'),
            rights(),
            h('p.sh-small', 'The link works on your local network, over plain http. Send it only to people you would let read your projects.')));
      }
      if (had) box.querySelector(`[data-k="${had}"]`)?.focus({ preventScroll: true });
    }

    paint();
    load().then(() => box.querySelector('[data-k="sh-copy"]')?.focus({ preventScroll: true }));
    timer = setInterval(() => (box.isConnected ? load() : clearInterval(timer)), 3000);
    return box;
  }, { cls: 'sh-pop' });
}

function paintVisitor(box, me) {
  clear(box,
    h('div.pop-h', h('b', 'You are a visitor'), 'This is someone else’s Playout, running on their computer at ', h('span.mono', location.host), '.'),
    h('div.sh-b',
      h('p', `You joined as ${me.name}, ${seatName(me.seat)}.`),
      rights('You'),
      h('p.sh-small', 'The owner can remove you or turn sharing off at any time.')));
}
