// Kits (spec 8.4): the component kit the layout and plan stages draw from, with its catalog, and the device kit.
// The catalog is read-only here. What research read in the repository carries its own footing.

import DV from '/kits/devices/devices.js';
import { footingTag, h, icon, plural } from '../ui.js';
import { featureRecords } from './records.js';
import { note, repaint, row, sectionBox, select } from './parts.js';

const KIND = { sdk: 'from the platform', custom: 'your own', third: 'third party' };
const catalogs = new Map(); // kit id → { data } | { error } | { loading }

function kitFile(id, onLoad) {
  let entry = catalogs.get(id);
  if (entry) return entry;
  entry = { loading: true };
  catalogs.set(id, entry);
  fetch(`/kits/components/${encodeURIComponent(id)}.json`)
    .then((r) => { if (!r.ok) throw new Error(`The catalog of "${id}" is not served by this app (${r.status}).`); return r.json(); })
    .then((data) => { catalogs.set(id, { data }); })
    .catch((error) => { catalogs.set(id, { error: error.message }); })
    .finally(onLoad);
  return entry;
}

export function kitsSection(ctx) {
  const { el, body } = sectionBox({ id: 'kits', title: 'Kits', file: 'playout.json', lead: 'A drawn part that is in the kit is cheap; one that is not has to be built, and is priced as such.' });
  const draft = () => ctx.drafts().settings;
  const pick = h('div');
  const catalogBox = h('div.kt-cat');
  const devices = h('div.kt-dev');
  const filter = h('input.in', { type: 'search', data: { k: 'kt-filter' }, attrs: { 'aria-label': 'Filter the catalog', placeholder: 'Filter parts' } });
  filter.addEventListener('input', () => paintCatalog());
  let open = false;
  let fromResearch = false;

  body.append(
    row('Component kit', 'What layout and plan may draw from, and what “already exists” means.', pick),
    catalogBox,
    h('div.sx-sub', 'Device kit'),
    devices);

  /** What the newest research read in this repository, if any has run. */
  const researched = () => (featureRecords(ctx.project(), () => paintCatalog()) ?? []).find((f) => f.record.stage?.ground?.catalog?.length);

  function paintCatalog() {
    const id = draft().now.kit;
    const read = researched();
    if (!read) fromResearch = false;
    const entry = id ? kitFile(id, () => paintCatalog()) : null;
    const rows = fromResearch ? read.record.stage.ground.catalog : entry?.data?.catalog;
    const q = filter.value.trim().toLowerCase();
    const shown = (rows ?? []).filter((r) => !q || `${r.name} ${r.node} ${r.built_with}`.toLowerCase().includes(q));
    if (!id && !read) return repaint(catalogBox, note('No kit. Layout still draws every screen; the plan cannot say which parts exist until research reads the repository.', 'kit'));
    const source = read ? h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': 'Which catalog' } }, [
      { on: false, name: 'The kit' },
      { on: true, name: 'What research read' },
    ].map((s) => h(`button${s.on === fromResearch ? '.on' : ''}`, { type: 'button', data: { k: `kt-src-${s.on}` }, attrs: { role: 'radio', 'aria-checked': String(s.on === fromResearch) }, onclick: () => { fromResearch = s.on; open = true; paintCatalog(); } }, s.name))) : null;
    const head = h('button.kt-toggle', { type: 'button', data: { k: 'kt-open' }, attrs: { 'aria-expanded': String(open) }, onclick: () => { open = !open; paintCatalog(); } },
      icon('chev'), h('span', open ? 'Hide the catalog' : 'Show the catalog'), rows ? h('small', plural(rows.length, 'part')) : null);
    let inner = null;
    if (open) {
      if (!fromResearch && entry?.loading) inner = [h('div.skel.kt-skel'), h('div.skel.kt-skel')];
      else if (!fromResearch && entry?.error) inner = h('div.fe-alert.err', h('p', entry.error), h('button.btn.sm', { type: 'button', data: { k: 'kt-retry' }, onclick: () => { catalogs.delete(id); paintCatalog(); } }, 'Try again'));
      else if (!fromResearch && !id) inner = note('No kit is picked.', 'kit');
      else inner = [
        h('p.sx-quiet', fromResearch ? `As research read it for “${read.title}”.` : 'The kit as shipped: every line is an assumption about your code until research reads it.'),
        filter,
        shown.length ? h('ul.kt-list', { attrs: { tabindex: '0', 'aria-label': 'Component catalog' } }, shown.map((r) => h('li',
          h('div.kt-h', h('b', r.name), h('code', r.node), footingTag(r.footing), r.kind ? h('small', KIND[r.kind] ?? r.kind) : null),
          h('p', r.built_with), r.limits ? h('p.kt-lim', r.limits) : null)))
          : h('p.sx-empty', 'Nothing matches that.'),
      ];
    }
    repaint(catalogBox, h('div.kt-bar', head, open ? source : null), inner);
  }

  function paintDevices() {
    const ids = (draft().now.targets ?? []).map((t) => t.id ?? t);
    const kit = DV.targets ?? [];
    const mine = kit.filter((t) => ids.includes(t.id));
    repaint(devices,
      h('p.sx-quiet', `${plural(kit.length, 'device')} and windows with their real sizes. Each number says whether it is published by the maker, derived, or an estimate.`),
      mine.length ? h('ul.kt-devs', mine.map((t) => {
        const facts = Object.values(t.facts ?? {});
        const n = (src) => facts.filter((f) => f.src === src).length;
        return h('li',
          h('b', t.name),
          h('span', plural(t.states.length, 'state')),
          h('span.kt-src', `${n('published')} published · ${n('derived')} derived · ${n('estimate')} estimated`),
          h('details', h('summary', { data: { k: `kt-f-${t.id}` } }, 'Numbers'),
            h('dl', facts.flatMap((f) => [h('dt', f.label), h('dd', `${f.v}${f.unit ? ` ${f.unit}` : ''}`, h(`i.ft.${f.src === 'published' ? 'read' : f.src === 'derived' ? 'stated' : 'assumed'}`, f.src))]))));
      })) : null,
      h('a.btn.sm', { href: '/web/kit-demo.html', target: '_blank', rel: 'noopener', data: { k: 'kt-demo' } }, 'Open the device kit'));
  }

  let lastDevices = '';
  function sync() {
    const kits = ctx.kits();
    const id = draft().now.kit ?? '';
    const options = [{ id: '', name: 'None' }, ...(kits?.components ?? []).map((k) => ({ id: k.id, name: k.name ?? k.id }))];
    if (id && !options.some((o) => o.id === id)) options.push({ id, name: `${id} (not found here)` });
    repaint(pick, select('kt-kit', 'Component kit', options, id, (v) => draft().set(['kit'], v || null), { disabled: ctx.readOnly() }),
      h('small.sx-under', 'One kit ships with Playout today. Kits of your own in .playout/kits/ are not listed here yet.'));
    paintCatalog();
    const key = JSON.stringify(draft().now.targets);
    if (key !== lastDevices) { lastDevices = key; paintDevices(); }
  }

  return { id: 'kits', el, body, sync };
}
