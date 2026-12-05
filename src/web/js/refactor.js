// Refactor UI/UX (PL-196): the short form that starts it, and the panel on the Brief canvas that shows the library
// access check, the live list of what research is doing now, and the way into the refactor board (PL-197).
import { LIBRARIES } from '/core/refactor.js';
import { request } from './api.js';
import { formPicker } from './controls.js';
import { dialog, h, icon, spinner } from './ui.js';

const enc = encodeURIComponent;
const UPLOAD_MAX = 1_400_000;

/** A screenshot as base64 PNG or JPEG, made smaller in the browser when it is too big to send. */
async function screenData(file) {
  const read = (blob) => new Promise((resolve, reject) => {
    const r = new FileReader();
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''));
    r.onerror = () => reject(new Error(`${file.name} could not be read.`));
    r.readAsDataURL(blob);
  });
  if (!/^image\/(png|jpeg)$/.test(file.type)) throw new Error(`${file.name} is not a PNG or JPEG.`);
  if (file.size <= UPLOAD_MAX) return read(file);
  const bitmap = await createImageBitmap(file);
  const scale = Math.min(1, 1290 / bitmap.width);
  const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(bitmap.width * scale), height: Math.round(bitmap.height * scale) });
  canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height);
  for (const quality of [0.85, 0.7, 0.55]) {
    const blob = await new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality));
    if (blob && blob.size <= UPLOAD_MAX) return read(blob);
  }
  throw new Error(`${file.name} is too large, even made smaller.`);
}

/**
 * The short form: which feature, what bothers you, where examples come from, and the current screens (the running
 * app's address, which is the go-ahead to capture it, or uploads). Makes the feature, adds the screens, then starts:
 * the access check runs first, and the feature page shows what happens next.
 */
export async function refactorDialog(projectId, navigate) {
  if (document.querySelector('.dlg-scrim')) return;
  const about = h('input.in', { attrs: { autofocus: true, maxlength: 120, placeholder: 'Onboarding', 'aria-label': 'Which feature?' } });
  const bothers = h('textarea.in.rf-ta', { rows: 2, attrs: { maxlength: 2000, placeholder: 'People drop off before they see their first plan.', 'aria-label': 'What bothers you?' } });
  const libraries = LIBRARIES.map((l) => ({ id: l.id, name: l.recommended ? `${l.name} (recommended)` : l.name }));
  let library = 'mobbin';
  const libraryHint = h('small', LIBRARIES[0].note);
  const pick = formPicker('refactor-library', 'Examples from', libraries, library, (id) => { library = id; libraryHint.textContent = LIBRARIES.find((l) => l.id === id).note; });
  const app = h('input.in', { type: 'url', attrs: { placeholder: 'http://localhost:3000', 'aria-label': 'Your running app' } });
  const files = h('input', { type: 'file', multiple: true, accept: 'image/png,image/jpeg', hidden: true });
  const chosen = h('span.rf-files', 'No screenshots chosen');
  files.addEventListener('change', () => { chosen.textContent = files.files.length ? `${files.files.length} screenshot${files.files.length === 1 ? '' : 's'}: ${[...files.files].map((f) => f.name).join(', ')}` : 'No screenshots chosen'; });
  const made = await dialog({
    title: 'Refactor UI/UX',
    sub: 'Research how other apps do a feature you have, and where yours breaks convention.',
    cls: 'rf-dlg',
    body: h('div.rf-form',
      h('div.field', h('label', 'Which feature?'), about),
      h('div.field', h('span.lbl', 'What bothers you?', h('em', 'optional')), bothers),
      h('div.field', h('span.lbl', 'Examples from'), pick, libraryHint),
      h('div.field', h('span.lbl', 'Your screens'),
        app,
        h('small', 'Playout opens this address in a headless browser and screenshots each step of the feature. Giving it is your go-ahead.'),
        h('div.rf-up', h('button.btn.sm', { type: 'button', onclick: () => files.click() }, icon('plus'), 'Upload screenshots'), chosen, files),
        h('small', 'Or instead: PNG or JPEG, in the order a person sees them. Crop out anything private first.'))),
    actions: [
      { label: 'Cancel' },
      {
        label: 'Start research', primary: true,
        on: async () => {
          if (!about.value.trim()) { about.setAttribute('aria-invalid', 'true'); about.focus(); throw new Error('Say which feature to refactor.'); }
          if (!app.value.trim() && !files.files.length) throw new Error('Give the address of your running app or upload screenshots.');
          const screens = [];
          for (const file of files.files) screens.push({ name: file.name, data: await screenData(file) });
          const { record } = await request('POST', `/api/projects/${enc(projectId)}/refactors`, { about: about.value.trim(), bothers: bothers.value.trim(), library, app: app.value.trim() || null });
          const base = `/api/projects/${enc(projectId)}/features/${enc(record.id)}/refactor`;
          for (const screen of screens) await request('POST', `${base}/uploads`, screen);
          await request('POST', `${base}/start`, {});
          return record;
        },
      },
    ],
  });
  if (made) navigate(`/p/${enc(projectId)}/f/${enc(made.id)}/brief`);
}

const OUTCOME = {
  unconfigured: 'no access',
  expired: 'signed out',
  plan: 'no access on this plan',
  'rate-limit': 'busy right now',
  transport: 'could not be reached',
};

/** The access check's card: what failed, Mobbin's own words, and the four ways on. Research waits for one of them. */
function accessCard(run, { onChoose, checking }) {
  const a = run.access ?? {};
  const name = run.libraryName ?? 'Mobbin';
  const library = LIBRARIES.find((l) => l.id === run.library) ?? LIBRARIES[0];
  const subscriber = a.outcome === 'expired' || a.outcome === 'unconfigured';
  return h('section.card.ap.rf-access', { attrs: { 'aria-label': 'Access check', 'aria-live': 'polite' } },
    h('h3.ap-h', h('span.rf-dot', { data: { s: 'off' } }), `${name}: ${OUTCOME[a.outcome] ?? 'no access'}`),
    h('p.ap-note', `Sign up for the best examples of how other apps do ${run.about}, or continue with web sources only. Research waits for your choice.`),
    a.message ? h('p.rf-said', a.message) : null,
    h('div.rf-acts',
      h('button.btn.pri.sm', { type: 'button', disabled: checking, onclick: () => onChoose('web') }, 'Continue with web sources'),
      h('a.btn.sm', { href: library.signup, target: '_blank', rel: 'noopener' }, 'Sign up / See plans'),
      subscriber ? h('a.btn.sm', { href: library.connect, target: '_blank', rel: 'noopener', title: `Playout reads the connection from ${run.store} as “Playout Mobbin”.` }, 'Connect Mobbin') : null,
      h('button.btn.sm', { type: 'button', disabled: checking, onclick: () => onChoose('recheck') }, checking ? 'Checking' : 'Recheck access')),
    h('p.rf-fine', `Mobbin’s search needs a Pro, Team or Enterprise plan; a Free account only browses. Subscribed already? Connect Mobbin, then Recheck: Playout reads the connection from ${run.store} as “Playout Mobbin” and never sees your password. Playout never signs up, signs in or pays for you.`));
}

const HEADS = {
  running: (run) => `Researching ${run.about}`,
  done: (run) => `Research ready: ${run.about}`,
  stopped: () => 'Research stopped',
  failed: () => 'Research could not finish',
  new: (run) => `Refactor ${run.about}`,
  checking: () => 'Checking access',
};

/**
 * @param {object} run the feature's refactor run (src/server/refactor-run.js readRefactorRun)
 * @param {{ running: boolean, stopping?: boolean, checking?: boolean, onStop: Function, onChoose: (choice?: string) => void,
 *   fileUrl: (path: string) => string, boardUrl: string, error?: string }} options
 */
export function refactorPanel(run, { running, stopping, checking, onStop, onChoose, fileUrl, boardUrl, error }) {
  const state = running ? 'running' : run.state === 'running' ? 'stopped' : run.state === 'checking' ? 'new' : run.state;
  if (state === 'waiting') return accessCard(run, { onChoose, checking });
  const via = run.library === 'mobbin' && run.choice !== 'web' && run.access?.ok ? `${run.libraryName}: connected` : 'Web sources only';
  const active = new Set((run.now ?? []).map((n) => n.worker));
  const finished = (run.steps ?? []).filter((s) => !(s.state === 'running' && active.has(s.worker)));
  const c = run.counts;
  return h('section.card.ap.rf', { data: { s: state }, attrs: { 'aria-label': 'Refactor research', 'aria-live': 'polite' } },
    h('div.ap-top',
      h('h3.ap-h', HEADS[state]?.(run) ?? 'Refactor research'),
      running ? h('button.btn.sm', { type: 'button', disabled: stopping, onclick: onStop }, stopping ? 'Stopping' : 'Stop') : null),
    h('p.rf-via', h('span.rf-dot', { data: { s: via === 'Web sources only' ? 'web' : 'on' } }), via),
    finished.length ? h('ul.ap-done', finished.map((s) => h('li', { data: { s: s.state } }, s.state === 'done' ? icon('ok') : h('span.ap-x', '–'), s.label))) : null,
    running && run.now?.length ? h('ul.ap-now', run.now.map((n) => h('li', spinner(), h('span', n.label)))) : null,
    state === 'done' && c ? h('p.ap-note', `${c.screens} of your screens, ${c.apps} apps, ${c.patterns} pattern${c.patterns === 1 ? '' : 's'} and ${c.breaks} convention break${c.breaks === 1 ? '' : 's'}.`) : null,
    state === 'failed' && (error || run.error) ? h('p.ap-note', error || run.error) : null,
    run.captureMisses?.length && !running ? h('p.rf-fine', `Not captured: ${run.captureMisses.join('; ')}`) : null,
    state === 'done' ? h('div.ap-open',
      h('a.btn.pri.sm', { href: boardUrl }, 'Open the board'),
      h('a.lk.ap-research', { href: fileUrl('refactor/research.md'), target: '_blank', rel: 'noopener' }, 'Read the research')) : null,
    ['new', 'failed', 'stopped'].includes(state) ? h('div.ap-open',
      h('button.btn.pri.sm', { type: 'button', disabled: checking, onclick: () => onChoose() }, state === 'new' ? 'Start research' : 'Try again')) : null);
}

export const refactorBoardUrl = (projectId, featureId) => `/p/${enc(projectId)}/f/${enc(featureId)}/refactor`;
