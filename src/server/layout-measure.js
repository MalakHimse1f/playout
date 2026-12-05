import { screenLibrary } from '../core/library.js';
import { readFile } from 'node:fs/promises';
import { DV } from '../../kits/devices/devices.js';
import { INTERACTIVE } from '../core/kit-checks.js';
import { componentPaint } from '../core/layout-studio.js';
import { heldViewport } from '../core/wire.js';
import { targetStates } from '../core/record.js';
import { deviceName } from '../core/targets.js';
import { renderFlatScreen, wireForPose } from '../web/js/layout/poses.js';
import { platformTap, readMeasurement } from './kit-measure.js';

const styles = ['../web/css/tokens.css', '../../kits/devices/devices.css', '../web/css/wire.css', '../web/css/layout.css'];
let css;

// Controls whose size and tap area the platform sets: a drawing cannot make them smaller, so they are not measured.
export const PLATFORM_SIZED = ['seg', 'toggle', 'stepper'];

// Serialized into the browser fixture. Sizes are unscaled platform units.
function measure(fixtures, interactive, platformSized) {
  const results = fixtures.map(({ cutouts, ...meta }, index) => {
    const frame = document.getElementById(`layout-${index}`);
    const issues = new Map();
    const add = (kind, item, amount, detail, more) => {
      const part = item.closest('[data-part]')?.dataset.part ?? '';
      const key = `${kind}/${part}`;
      if (amount > (issues.get(key)?.amount ?? 0)) issues.set(key, { ...meta, kind, part, amount, detail, ...more });
    };
    const isControl = (part) => interactive.includes(part.dataset.wfNode) || part.matches('.wf-nb, .wf-tab, .wf-sideitem, .wf-swipe, .wf-act');
    // A control under a camera or another region the device keeps for itself, from the kit's numbers: Guides need not be on.
    for (const cut of cutouts) {
      const host = frame.querySelector(`.st-rg[data-r="${CSS.escape(cut.region)}"]`)?.getBoundingClientRect();
      if (!host) continue;
      const left = host.left + cut.x, top = host.top + cut.y;
      for (const part of frame.querySelectorAll('[data-part]')) {
        if ((meta.over && !part.closest(meta.over)) || !isControl(part) || getComputedStyle(part).visibility === 'hidden') continue;
        const box = part.getBoundingClientRect();
        const across = Math.min(box.right, left + cut.w) - Math.max(box.left, left);
        const down = Math.min(box.bottom, top + cut.h) - Math.max(box.top, top);
        if (across > 1 && down > 1) add('reserved', part, Math.round(Math.min(across, down)), `sits under the ${cut.id}`, { cutout: cut.id });
      }
    }
    for (const region of frame.querySelectorAll('.st-rg')) {
      const measured = region.getBoundingClientRect();
      if (!measured.width || !measured.height) continue;
      // A moment over another screen is about its sheet or alert: what is beneath is covered and is measured on its own screen.
      const onTop = (el) => !meta.over || Boolean(el.closest(meta.over));
      for (const part of region.querySelectorAll('[data-part]')) {
        const type = part.dataset.wfNode;
        if (!onTop(part) || platformSized.includes(type)) continue;
        const children = type === 'seg' ? part.querySelectorAll('.wf-segi') : type === 'chips' ? part.querySelectorAll('.wf-chip') : [part];
        const tap = isControl(part);
        if (tap && getComputedStyle(part).visibility !== 'hidden') for (const child of children) {
          const { width, height } = child.getBoundingClientRect();
          const small = Math.floor(Math.min(width, height));
          if (small > 0 && meta.tap - small > 1) add('tap', part, meta.tap - small, `${Math.round(width)} × ${Math.round(height)} ${meta.unit}, needs ${meta.tap} × ${meta.tap} ${meta.unit}`);
        }
      }
      const text = document.createTreeWalker(region, NodeFilter.SHOW_TEXT);
      for (let node = text.nextNode(); node; node = text.nextNode()) {
        const el = node.parentElement;
        if (!node.textContent.trim() || !el.closest('.wf') || !onTop(el) || el.closest('[data-wf-text="truncate"]') || getComputedStyle(el).visibility === 'hidden') continue;
        const overflow = getComputedStyle(el);
        if (!['hidden', 'clip'].includes(overflow.overflowX) && !['hidden', 'clip'].includes(overflow.overflowY)) continue;
        const horizontal = el.scrollWidth - el.clientWidth;
        const vertical = el.scrollHeight - el.clientHeight;
        const excess = Math.max(horizontal, vertical);
        if (el.clientWidth > 0 && excess > 1) add('text', el, excess, `“${node.textContent.trim().slice(0, 100)}” overflows by ${excess} ${meta.unit} ${horizontal >= vertical ? 'horizontally' : 'vertically'}`);
      }
      for (const pane of region.querySelectorAll('.wf-body, .wf-shbody')) {
        // A single compact phone surface and a list can scroll on their own.
        if (!onTop(pane) || getComputedStyle(pane).visibility === 'hidden' || pane.classList.contains('wf-scroll-pane') || (meta.phone && !pane.closest('.wf-pane'))) continue;
        const bounds = pane.getBoundingClientRect();
        const end = bounds.bottom - parseFloat(getComputedStyle(pane).paddingBottom);
        for (const node of pane.querySelectorAll('[data-part]')) {
          if (node.closest('.wf-list, .wf-section') || getComputedStyle(node).visibility === 'hidden') continue;
          const excess = Math.round(node.getBoundingClientRect().bottom - end);
          if (bounds.height > 0 && excess > 2) add('cutoff', node, excess, `${excess} ${meta.unit} below the content area`);
        }
      }
      for (const row of region.querySelectorAll('.wf-studio-row')) {
        const lines = new Map();
        const bounds = row.getBoundingClientRect();
        for (const cell of row.children) {
          const box = cell.getBoundingClientRect();
          lines.set(Math.round(box.top), { cell, gap: Math.round(bounds.right - box.right) });
        }
        for (const { cell, gap } of lines.values()) if (gap > 3) add('space', cell.querySelector('[data-part]') ?? cell, gap, `${gap} ${meta.unit} empty at the end of a row`);
      }
    }
    // PL-207: how tall each collapsing part is drawn. The still is at least its stated height and may stand taller,
    // and it collapses from the height it is drawn at, so the spec states that one.
    const drawn = [...frame.querySelectorAll('[data-wf-behavior="collapse-on-scroll"][data-part]')]
      .filter((part) => !meta.over || part.closest(meta.over))
      .map((part) => ({ ...meta, kind: 'drawn', part: part.dataset.part, amount: Math.round(part.getBoundingClientRect().height) }));
    return [...issues.values(), ...drawn];
  });
  const report = document.createElement('pre');
  report.id = 'report';
  report.textContent = encodeURIComponent(JSON.stringify(results));
  document.body.replaceChildren(report);
}

/** One Chrome run measures each flat drawing at its actual logical width. Variants share the fixture. */
export async function measureLayouts(record, project, layouts) {
  css ??= Promise.all(styles.map((file) => readFile(new URL(file, import.meta.url), 'utf8'))).then((sheets) => sheets.join('\n'));
  // Only the devices and sizes this feature ships: a web-only feature in an app that also ships to iPhone measures the web,
  // at the sizes the project draws for it.
  const shipped = new Map();
  for (const { target, state } of targetStates(record, project)) shipped.set(target, [...(shipped.get(target) ?? []), state]);
  const fixtures = [], drawings = [], counts = layouts.map(() => new Set()), undrawn = layouts.map(() => new Set()), measured = new Map();
  for (const [variant, layout] of layouts.entries()) {
    const devices = [...shipped.keys()].map((id) => {
      const kit = layout.deviceKits?.[id]?.kit;
      return kit ? DV.buildTarget(kit) : DV.targets.find((device) => device.id === id);
    }).filter(Boolean);
    for (const device of devices) for (const { id: state } of device.states.filter(({ id }) => shipped.get(device.id).includes(id))) {
      const deviceKit = layout.deviceKits?.[device.id]?.kit;
      for (const entry of layout.screens) {
        const { wire, raw, adapted } = wireForPose(layout, entry, device.id, state);
        // A pose no one drew for this screen (a device added after the drawing) shows another pose's drawing. That is
        // not the drawing, so it is left out and named, and the check never passes it.
        if (adapted) undrawn[variant].add(`${device.id}/${state}`);
        if (!wire || adapted) continue;
        const { regions } = heldViewport(device.id, state, deviceKit);
        const unit = regions[0]?.unit ?? 'px';
        // Guides off: the check reads the reserved regions from the kit, never from what Guides draw.
        const flat = renderFlatScreen(device.id, state, wire, { ...componentPaint(layout, device.id), deviceKit, library: screenLibrary(layout, entry, device.id), poseGuides: false });
        const id = `layout-${fixtures.length}`;
        drawings.push(`<div id="${id}" style="font-size:${DV.EM}px;position:relative">${flat.html}</div>`);
        fixtures.push({ variant, screen: entry.id, target: device.id, state, unit, tap: platformTap[unit] ?? 24, over: raw?.over ? (raw.alert ? '.wf-alert' : '.wf-sheet') : '',
          phone: device.id === 'iphone' || (device.kind === 'fold' && state.startsWith('closed')),
          cutouts: regions.flatMap((r) => (r.reserved ?? []).map((cut) => ({ region: r.id, ...cut }))) });
        counts[variant].add(`${device.id}/${state}`);
        measured.set(device.id, { target: device.id, name: deviceName(device.id), unit, tap: platformTap[unit] ?? 24 });
      }
    }
  }
  const input = JSON.stringify(fixtures).replaceAll('<', '\\u003c');
  const page = `<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'"><style>*{box-sizing:border-box}${await css}</style><body>${drawings.join('')}<script>(${measure})(${input},${JSON.stringify([...INTERACTIVE])},${JSON.stringify(PLATFORM_SIZED)})</script></body>`;
  const results = (await readMeasurement(page)).flat();
  return counts.map((states, variant) => {
    // One finding per part and kind, however many screens and states show that part: it is one thing to fix.
    // The screen and state shown first are where it is seen first in the layout's order.
    const find = new Map();
    const drawn = [];
    for (const { variant: id, ...item } of results) {
      if (id !== variant) continue;
      if (item.kind === 'drawn') {
        drawn.push({ screen: item.screen, target: item.target, state: item.state, part: item.part, height: item.amount });
        continue;
      }
      const key = item.part ? `${item.part}/${item.kind}` : `${item.screen}//${item.kind}`;
      const previous = find.get(key);
      const affected = [...new Set([...(previous?.affected ?? []), `${item.target}/${item.state}`])];
      const screens = [...new Set([...(previous?.screens ?? []), item.screen])];
      const first = previous ?? item;
      find.set(key, { ...first, amount: Math.max(item.amount, previous?.amount ?? 0), detail: item.amount > (previous?.amount ?? 0) ? item.detail : first.detail, key, affected, screens });
    }
    const findings = [...find.values()].sort((a, b) => b.amount - a.amount);
    return { states: states.size, sizes: [...states], undrawn: [...undrawn[variant]], devices: [...measured.values()], issues: findings.filter((item) => item.kind !== 'space'), notes: findings.filter((item) => item.kind === 'space'), drawn };
  });
}
