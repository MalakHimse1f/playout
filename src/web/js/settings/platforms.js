// Where it ships: the targets of the device kit, the states each is drawn in, and the oldest OS version.

import { DV } from '/kits/devices/devices.js';
import { DUO_SIX_CONFIGS, buildOfTarget, buildsAndConfigurations } from '/core/sizing.js';
import { enter, h, icon, plural, toast } from '../ui.js';
import { targets as targetsOf } from '../steps/common.js';
import { equal, read } from './model.js';
import { note, outline, repaint, sectionBox } from './parts.js';

/** What a newly added target is drawn in, as the server picks for a new project. */
const firstStates = (device) => {
  const ids = device.states.map((s) => s.id);
  const wanted = device.id === 'duo' ? ['closed', 'open-landscape'] : [ids[0]];
  return wanted.filter((s) => ids.includes(s));
};

export function platformsSection(ctx) {
  const { el, body } = sectionBox({ id: 'platforms', title: 'Where it ships', file: 'playout.json', lead: 'The devices and windows the product ships to, and the states each is drawn in. Builds and layout configurations for sizing come straight from this list.' });
  const draft = () => ctx.drafts().settings;
  const summary = h('p.pf-summary');
  const shipped = h('div.pf-list', { data: { block: 'targets' } });
  const more = h('div.pf-more');
  body.append(summary, shipped, more);
  let known = null;

  const raw = (id) => read(draft().now, ['targets', id]);

  function setStates(device, target, next) {
    // Keep the primary state first; the rest in the order the kit lists them.
    const order = device.states.map((s) => s.id);
    const first = next.includes(target.states[0]) ? target.states[0] : next.slice().sort((a, b) => order.indexOf(a) - order.indexOf(b))[0];
    const before = read(draft().base, ['targets', target.id])?.states ?? [];
    let states = [first, ...next.filter((s) => s !== first).sort((a, b) => order.indexOf(a) - order.indexOf(b))];
    if (before.length === states.length && before.every((s) => states.includes(s)) && before[0] === first) states = before;
    draft().set(['targets', target.id], { ...raw(target.id), states });
  }

  function remove(id, name) {
    draft().set(['targets', id], undefined);
    toast(`${name} removed. Not saved yet.`, { quiet: true, action: { label: 'Undo', on: () => draft().revert(['targets', id]) } });
  }

  function card(t, i, device) {
    const changed = !equal(read(draft().base, ['targets', t.id]) ?? null, raw(t.id) ?? null);
    const added = !read(draft().base, ['targets', t.id]);
    const os = h('input.in.pf-os', { value: t.min_os ?? '', data: { k: `os-${t.id}` }, attrs: { 'aria-label': `Oldest OS version for ${t.name}`, placeholder: 'Not said' } });
    os.addEventListener('change', () => {
      const next = { ...raw(t.id) };
      if (os.value.trim()) next.min_os = os.value.trim(); else delete next.min_os;
      draft().set(['targets', t.id], next);
    });
    const known = device?.states ?? t.states.map((id) => ({ id, label: id }));
    const unknown = t.states.filter((s) => !known.some((x) => x.id === s)).map((id) => ({ id, label: id }));
    const build = buildOfTarget(t.id);
    const hasAllSixDuo = t.id === 'duo' && DUO_SIX_CONFIGS.every((id) => t.states.includes(id));
    return h(`div.pf-card${added ? '.new' : ''}`, { data: { target: t.id, block: `target:${t.id}` } },
      h('div.pf-h',
        h('div.pf-name', h('b', t.name), h('span', `${plural(t.states.length, 'configuration')} · ${build.name} build`), added ? h('i.tag.ink', 'new') : changed ? h('i.tag', 'changed') : null, i === 0 ? h('i.tag', { title: 'Decision options are drawn here first' }, 'drawn first') : null),
        h('label.pf-oslab', h('span', 'Oldest OS'), os),
        h('div.pf-acts',
          t.id === 'duo' && !hasAllSixDuo ? h('button.btn.sm.quiet', { type: 'button', data: { k: 'duo-six' }, title: 'Turn on all six iPhone Duo layout configurations: closed portrait, closed landscape, open landscape, open portrait, book and tabletop', onclick: () => setStates(device ?? { states: known }, t, [...new Set([...t.states, ...DUO_SIX_CONFIGS])]) }, 'Enable all 6 poses') : null,
          i > 0 ? h('button.btn.sm.quiet', { type: 'button', data: { k: `first-${t.id}` }, title: 'Draw decision options on this target first', onclick: () => draft().set(['order'], [t.id, ...read(draft().now, ['order']).filter((x) => x !== t.id)]) }, 'Draw first') : null,
          h('button.btn.sm.quiet', { type: 'button', data: { k: `remove-${t.id}` }, onclick: () => remove(t.id, t.name) }, 'Remove'))),
      h('div.pf-states', { attrs: { role: 'group', 'aria-label': `States of ${t.name}` } },
        [...known, ...unknown].map((s) => {
          const on = t.states.includes(s.id);
          const stateLabel = t.id === 'duo' && s.id === 'seated' ? 'Tabletop (seated)' : s.label;
          return h(`button.pf-st${on ? '.on' : ''}`, {
            type: 'button', data: { k: `st-${t.id}-${s.id}` }, attrs: { 'aria-pressed': String(on) },
            title: on ? `Stop drawing ${stateLabel}` : `Draw ${stateLabel}`,
            onclick: () => {
              if (on && t.states.length === 1) return toast(`${t.name} needs at least one state. Remove the target instead.`, { quiet: true });
              setStates(device ?? { states: known }, t, on ? t.states.filter((x) => x !== s.id) : [...t.states, s.id]);
            },
          }, outline(t.id, s.id, { height: 70, width: 100 }), h('span.pf-st-l', h(`i.box${on ? '.on' : ''}`), h('span', stateLabel)));
        })));
  }

  function sync() {
    const kits = ctx.kits();
    const devices = DV.targets;
    const list = targetsOf(draft().now, kits);
    const ids = list.map((t) => t.id);
    const fresh = known ? ids.filter((id) => !known.includes(id)) : [];
    const removed = targetsOf(draft().base, kits).filter((t) => !ids.includes(t.id));
    known = ids;
    const counts = buildsAndConfigurations(list);
    summary.hidden = !list.length;
    if (list.length) {
      const names = counts.byBuild.map((b) => b.name).join(', ');
      summary.textContent = `${plural(counts.builds, 'build')} (${names}) and ${plural(counts.configurations, 'layout configuration')}.`;
    }
    repaint(shipped,
      list.length ? list.map((t, i) => card(t, i, devices.find((d) => d.id === t.id))) : h('p.sx-empty', 'No target yet. Add one below: nothing can be drawn without it.'),
      removed.map((t) => h('div.pf-gone',
        h('span', h('b', t.name), ' will no longer be shipped to once you save.'),
        h('button.btn.sm', { type: 'button', data: { k: `undo-${t.id}` }, onclick: () => draft().revert(['targets', t.id]) }, 'Undo'))));
    for (const id of fresh) { const c = shipped.querySelector(`[data-target="${CSS.escape(id)}"]`); if (c) enter(c, { y: 14 }); }
    const rest = devices.filter((d) => !ids.includes(d.id));
    repaint(more,
      !devices.length ? note('The device kit did not load, so targets cannot be added here. Reload the page.', 'device')
        : rest.length && !ctx.readOnly() ? [
          h('div.sx-sub', 'Add a target'),
          h('div.pf-add', rest.map((d) => h('button.pf-addb', {
            type: 'button', data: { k: `add-${d.id}` },
            onclick: () => { draft().set(['targets', d.id], { id: d.id, states: firstStates(d) }); },
          }, outline(d.id, firstStates(d)[0], { height: 44, width: 64 }), h('span', h('b', d.name), h('small', plural(d.states.length, 'state'))), icon('plus')))),
        ] : null,
      note('Outlines are the device kit’s own, at each state’s real proportions. Surface kits are managed in Kits.', 'device'));
  }

  return { id: 'platforms', el, body, sync };
}
