// Boot and routes. History API; the server answers index.html for every path that is not /api, /core, /kits or /files.
//
//   /                                  projects               views/home.js
//   /p/:project                        one project            views/project.js  mount
//   /p/:project/settings[/:section]    its settings           views/project.js  mountSettings
//   /p/:project/f/:feature[/:step]     the workspace          frame.js          mountFrame
//   /p/:project/f/:feature/concepts    concepts canvas        concepts/canvas.js mountConcepts
//   /p/:project/f/:feature/refactor    refactor board         board/canvas.js   mountRefactorBoard
//   /adopt/:id                         adopting folders       views/adopt.js    mountAdopt
//
// A view is mount(root, params, { navigate }) → unmount function, or { unmount, update(params) } when it can take
// new params without being rebuilt (the workspace switches steps that way).

import { registerPolicyAdapter, registerReadyCheck } from '/core/record.js';
import { registerRenderExtension } from '/core/render.js';
import { registerPlaybookCore } from '/core/playbook-policy.js';
import { profileReadyCheck, profileRenderExtension } from '/core/profile.js';
import { actions, getState } from './state.js';
import { registerCapabilitiesWeb } from './capabilities.js';
import { registerEngineeringWeb } from './decide/engineering.js';
import { registerKitsWeb } from './settings/kit-review.js';
import { registerPlaybookWeb } from './settings/playbook.js';
import { registerProfileApi, registerProfileSelectors } from './settings/profile.js';
import { registerSmallChangesWeb } from './single.js';
import { stateBlock } from './chrome.js';
import { installSegmentedControls } from './segmented.js';
import { restorePlace } from './live.js';
import { h, installSprings, keys } from './ui.js';
import { mount as home } from './views/home.js';
import { mountOutcomes } from './views/outcomes.js';
import { mount as project, mountSettings } from './views/project.js';
import { mountFrame } from './frame.js';
import { mountLibrary } from './views/library.js';
import { mountAdopt } from './views/adopt.js';
import { mountConcepts } from './concepts/canvas.js';
import { mountRefactorBoard } from './board/canvas.js';

const ROUTES = [
  { name: 'home', re: /^\/$/, keys: [], mount: home },
  { name: 'library', re: /^\/library\/?$/, keys: [], mount: mountLibrary },
  { name: 'adopt', re: /^\/adopt\/([a-f0-9]+)\/?$/, keys: ['id'], mount: mountAdopt },
  { name: 'project', re: /^\/p\/([^/]+)\/?$/, keys: ['project'], mount: project },
  { name: 'outcomes', re: /^\/p\/([^/]+)\/outcomes\/?$/, keys: ['project'], mount: mountOutcomes },
  { name: 'settings', re: /^\/p\/([^/]+)\/settings(?:\/([^/]+))?\/?$/, keys: ['project', 'section'], mount: mountSettings },
  { name: 'concepts', re: /^\/p\/([^/]+)\/f\/([^/]+)\/concepts\/?$/, keys: ['project', 'feature'], mount: mountConcepts },
  { name: 'refactor', re: /^\/p\/([^/]+)\/f\/([^/]+)\/refactor\/?$/, keys: ['project', 'feature'], mount: mountRefactorBoard },
  { name: 'feature', re: /^\/p\/([^/]+)\/f\/([^/]+)(?:\/([^/]+))?\/?$/, keys: ['project', 'feature', 'step'], mount: mountFrame },
];

const root = document.getElementById('app');
let current = null; // { route, params, key, handle: { unmount, update? } }

function match(pathname) {
  for (const route of ROUTES) {
    const m = route.re.exec(pathname);
    if (m) return { route, params: Object.fromEntries(route.keys.map((k, i) => [k, m[i + 1] ? decodeURIComponent(m[i + 1]) : undefined])) };
  }
  return null;
}

/** Goes to a path inside the app. { replace } rewrites the current history entry instead of adding one. */
export function navigate(path, { replace = false } = {}) {
  if (path === location.pathname + location.search) return render();
  history[replace ? 'replaceState' : 'pushState'](null, '', path);
  render();
}

// The same view with the same identity (one feature, one project's settings) takes new params without a rebuild.
const identity = (m) => (m.route.name === 'feature' ? `f/${m.params.project}/${m.params.feature}` : m.route.name === 'settings' ? `s/${m.params.project}` : `${m.route.name}/${JSON.stringify(m.params)}`);

function render() {
  const m = match(location.pathname);
  if (!m) return notFound();
  const key = identity(m);
  if (current && current.key === key && current.handle.update) {
    current.params = m.params;
    current.handle.update(m.params);
    return;
  }
  const old = current;
  current = null;
  if (old) {
    try { old.handle.unmount?.(); } catch (error) { console.error(error); }
    const el = old.el;
    el.classList.add('leaving');
    setTimeout(() => el.remove(), 280);
  }
  const host = h('div.view-host', { style: { position: 'absolute', inset: '0' } });
  root.append(host);
  const result = m.route.mount(host, m.params, { navigate });
  const handle = typeof result === 'function' ? { unmount: result } : result ?? {};
  const el = host.firstElementChild ?? host;
  el.classList.add('entering');
  el.addEventListener('animationend', () => el.classList.remove('entering'), { once: true });
  current = { route: m.route, params: m.params, key, handle, el: host };
}

function notFound() {
  current?.handle.unmount?.();
  current?.el.remove();
  const host = h('div.view-host', { style: { position: 'absolute', inset: '0' } },
    h('div.view.dots', h('div.fill', stateBlock({ glyph: 'search', title: 'Nothing lives at this address', text: 'The link may be old, or the project was removed.', acts: [h('a.btn.pri', { href: '/' }, 'All projects')] }))));
  root.append(host);
  current = { route: null, params: {}, key: 'notfound', handle: {}, el: host };
}

// Links inside the app go through the router.
document.addEventListener('click', (e) => {
  if (e.defaultPrevented || e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
  const a = e.target.closest('a[href]');
  if (!a || a.target || a.hasAttribute('download')) return;
  const url = new URL(a.href, location.href);
  if (url.origin !== location.origin || /^\/(api|core|kits|files|web)\//.test(url.pathname) || url.hash && url.pathname === location.pathname) return;
  e.preventDefault();
  navigate(url.pathname + url.search);
});
addEventListener('popstate', render);

async function boot() {
  installSprings();
  const ok = await actions.boot();
  if (!ok) {
    // The server answered, and asked for the key: settings/join.js shows where the link goes.
    if (getState().refused) return;
    // Playout is not running: the page opens by itself when it starts.
    const again = () => { clearTimeout(waiting); boot(); };
    const waiting = setTimeout(again, 2000);
    root.replaceChildren(h('div.view.dots.boot-wait', h('div.fill', stateBlock({
      glyph: 'agent', title: 'Playout is not answering', text: `${getState().errors.boot ?? 'The server did not answer.'} This page opens by itself when Playout runs again.`,
      acts: [h('button.btn.pri', { type: 'button', onclick: again }, 'Try again')],
    }))));
    return;
  }
  // A visitor who has not joined sees only the way in (settings/join.js), and joining reloads the page.
  const { me } = getState();
  root.querySelector(':scope > .boot-wait')?.remove();
  if (me.owner === false && !me.name) return;
  render();
  restorePlace(); // after a reload that took up a newer Playout
}

keys('g', () => { if (!/\/layout\/?$/.test(location.pathname)) navigate('/'); });
registerReadyCheck('profile', profileReadyCheck);
registerRenderExtension('profile', profileRenderExtension);
registerProfileApi();
registerProfileSelectors();
registerPlaybookCore({ registerPolicyAdapter, registerReadyCheck, registerRenderExtension });
registerPlaybookWeb();
registerEngineeringWeb();
registerKitsWeb();
registerCapabilitiesWeb();
registerSmallChangesWeb();
installSegmentedControls();
boot();
