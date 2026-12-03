// Kits (spec 8.4): the component kit the layout and plan stages draw from, with its catalog, and the device kit.
// The catalog is read-only here. What research read in the repository carries its own footing.

import DV from '/kits/devices/devices.js';
import { kitLimits } from '/core/kit-checks.js';
import { api } from '../api.js';
import { footingTag, h, plural } from '../ui.js';
import { disclosure, disclosureMark } from '../controls.js';
import { kitReview } from './kit-review.js';
import { featureRecords } from './records.js';
import { note, repaint, row, sectionBox, select } from './parts.js';

const KIND = { sdk: 'from the platform', custom: 'your own', third: 'third party' };
export function kitsSection(ctx) {
  const { el, body } = sectionBox({ id: 'kits', title: 'Kits', file: 'playout.json', lead: 'Review and manage component, device, surface and rule preset kits.' });
  const draft = () => ctx.drafts().settings;
  const pick = h('div');
  const catalogBox = h('div.kt-cat');
  const devices = h('div.kt-dev');
  const review = kitReview(ctx);
  const catalogs = new Map();
  const filter = h('input.in', { type: 'search', data: { k: 'kt-filter' }, attrs: { 'aria-label': 'Filter the catalog', placeholder: 'Filter parts' } });
  filter.addEventListener('input', () => paintCatalog());
  let open = false;
  let fromResearch = false;

  body.append(
    review.el,
    row('Component kit', 'Optional. Applies to new features.', pick),
    h('a.btn.sm', { href: '/library' }, 'Browse the component library'),
    catalogBox,
    h('div.sx-sub', 'Device kit'),
    devices);

  /** What the newest research read in this repository, if any has run. */
  const researched = () => (featureRecords(ctx.project(), () => paintCatalog()) ?? []).find((f) =>
    f.record.stage?.ground?.catalog?.length && (f.record.kitTrial?.id ?? f.record.kitPin?.id ?? ctx.project().settings.kit) === draft().now.kit);

  function kitFile(id) {
    if (!catalogs.has(id)) {
      catalogs.set(id, { loading: true });
      api.kitRevision(ctx.project().id, id)
        .then(({ kit }) => catalogs.set(id, { data: kit }))
        .catch((error) => catalogs.set(id, { error: error.message }))
        .finally(paintCatalog);
    }
    return catalogs.get(id);
  }

  function paintCatalog() {
    const id = draft().now.kit;
    const read = researched();
    if (!read) fromResearch = false;
    const entry = id && (!fromResearch && open) ? kitFile(id) : catalogs.get(id);
    const rows = fromResearch ? read.record.stage.ground.catalog : entry?.data?.catalog;
    const q = filter.value.trim().toLowerCase();
    const shown = (rows ?? []).filter((r) => !q || `${r.name} ${r.node} ${r.built_with}`.toLowerCase().includes(q));
    if (!id && !read) return repaint(catalogBox, note('No kit. Layout still draws every screen; the plan cannot say which parts exist until research reads the repository.', 'kit'));
    const source = read ? h('div.seg', { attrs: { role: 'radiogroup', 'aria-label': 'Which catalog' } }, [
      { on: false, name: 'The kit' },
      { on: true, name: 'What research read' },
    ].map((s) => h(`button${s.on === fromResearch ? '.on' : ''}`, { type: 'button', data: { k: `kt-src-${s.on}` }, attrs: { role: 'radio', 'aria-checked': String(s.on === fromResearch) }, onclick: () => { fromResearch = s.on; open = true; paintCatalog(); } }, s.name))) : null;
    const head = h('button.kt-toggle', { type: 'button', data: { k: 'kt-open' }, attrs: { 'aria-expanded': String(open) }, onclick: () => { open = !open; paintCatalog(); } },
      disclosureMark(), h('span', open ? 'Hide the catalog' : 'Show the catalog'), rows ? h('small', plural(rows.length, 'part')) : null);
    let inner = null;
    if (open) {
      if (!fromResearch && entry?.loading) inner = [h('div.skel.kt-skel'), h('div.skel.kt-skel')];
      else if (!fromResearch && entry?.error) inner = h('div.fe-alert.err', h('p', entry.error), h('button.btn.sm', { type: 'button', data: { k: 'kt-retry' }, onclick: () => { catalogs.delete(id); paintCatalog(); } }, 'Try again'));
      else if (!fromResearch && !id) inner = note('No kit is picked.', 'kit');
      else inner = [
        h('p.sx-quiet', fromResearch ? `As research read it for “${read.title}”.` : 'Catalog bindings describe which APIs to build with. Research checks whether your code uses them.'),
        filter,
        shown.length ? h('ul.kt-list', { attrs: { tabindex: '0', 'aria-label': 'Component catalog' } }, shown.map((r) => h('li',
          h('div.kt-h', h('b', r.name), h('code', r.node), footingTag(r.footing), r.kind ? h('small', KIND[r.kind] ?? r.kind) : null),
          h('p', r.built_with), r.limits ? h('p.kt-lim', kitLimits(entry?.data, r)) : null)))
          : h('p.sx-empty', 'Nothing matches that.'),
      ];
    }
    repaint(catalogBox, h('div.kt-bar', head, open ? source : null), inner);
  }

  function paintDevices() {
    const ids = (draft().now.targets ?? []).map((t) => t.id ?? t);
    const overlays = draft().now.kitOverlays?.devices ?? {};
    const kit = DV.targets ?? [];
    const mine = kit.filter((t) => ids.includes(t.id));
    const overlayNames = Object.entries(overlays).map(([target, ov]) => `${ov.name || target}`);
    repaint(devices,
      h('p.sx-quiet', `${plural(kit.length, 'device')} and windows with their real sizes. Each number says whether it is published by the maker, derived, or an estimate.`),
      overlayNames.length ? h('p.sx-quiet', `Active team overlays: ${overlayNames.join(', ')}.`) : null,
      mine.length ? h('ul.kt-devs', mine.map((t) => {
        const facts = Object.values(t.facts ?? {});
        const n = (src) => facts.filter((f) => f.src === src).length;
        const ov = overlays[t.id];
        return h('li',
          h('b', ov?.name || t.name, ov ? h('i.tag', 'overlay') : null),
          h('span', plural(t.states.length, 'state')),
          h('span.kt-src', `${n('published')} published · ${n('derived')} derived · ${n('estimate')} estimated`),
          disclosure({ key: `kt-f-${t.id}`, cls: 'kt-nums', summary: 'Numbers',
            body: () => h('dl', facts.flatMap((f) => [h('dt', f.label), h('dd', `${f.v}${f.unit ? ` ${f.unit}` : ''}`, h(`i.ft.${f.src === 'published' ? 'read' : f.src === 'derived' ? 'stated' : 'assumed'}`, f.src))])) }));
      })) : null,
      h('a.btn.sm', { href: '/web/kit-demo.html', target: '_blank', rel: 'noopener', data: { k: 'kt-demo' } }, 'Open the device kit'));
  }

  let lastDevices = '';
  function sync() {
    review.sync();
    const kits = ctx.kits();
    const id = draft().now.kit ?? '';
    const options = [{ id: '', name: 'None' }, ...(kits?.components ?? []).map((k) => ({ id: k.id, name: k.name ?? k.id }))];
    if (id && !options.some((o) => o.id === id)) options.push({ id, name: id });
    repaint(pick, select('kt-kit', 'Component kit', options, id, (v) => draft().set(['kit'], v || null), { disabled: ctx.readOnly() }),
      h('small.sx-under', 'Review a team revision above to use it for new features.'));
    paintCatalog();
    const key = JSON.stringify([draft().now.targets, draft().now.kitOverlays?.devices]);
    if (key !== lastDevices) { lastDevices = key; paintDevices(); }
  }

  return { id: 'kits', el, body, sync, show: review.show, destroy: review.destroy };
}
