// The layout check's words, worked out from what it measured: the devices this feature ships, how big a thing must be
// to tap or click on each, and each issue in a title and a sentence. No page here, so the words can be tested.

import { DV } from '/kits/devices/devices.js';
import { PLATFORM_TAP } from '/core/kit-checks.js';
import { shortLabel } from './poses.js';

const plural = (n, word) => `${n} ${n === 1 ? word : `${word}s`}`;
const nameOf = (layout, id) => layout.parts.find((p) => p.id === id)?.name ?? 'Part';
const screenName = (layout, id) => layout.screens.find((s) => s.id === id)?.name ?? id;
const list = (items) => (items.length > 1 ? `${items.slice(0, -1).join(', ')} and ${items.at(-1)}` : items[0] ?? '');

// A web page or a desktop window is clicked as well as tapped; a phone, a fold and a tablet are touched.
const clicked = (target) => DV.targets.find(({ id }) => id === target)?.kind === 'win';
const unitOf = (target, state) => { try { return DV.viewport(target, state).regions[0]?.unit ?? 'px'; } catch { return 'px'; } };
const onDevice = ({ target, name }) => (target === 'web' ? 'in a web browser' : `on ${name}`);

/** The devices a check is about: the ones it measured, or before it has run, the ones the feature ships (layout columns). */
export function checkedDevices(report, all = []) {
  if (report?.devices?.length) return report.devices;
  const seen = new Map();
  for (const c of all) if (!seen.has(c.target)) {
    const unit = unitOf(c.target, c.state);
    seen.set(c.target, { target: c.target, name: c.device, unit, tap: PLATFORM_TAP[unit] ?? 24 });
  }
  return [...seen.values()];
}

/** How the check works, in the words of the devices it is about. */
export function howText(devices) {
  const sizes = devices.map((d) => `${d.tap} × ${d.tap} ${d.unit} ${onDevice(d)}`);
  const verb = devices.every((d) => clicked(d.target)) ? 'click' : devices.some((d) => clicked(d.target)) ? 'tap or click' : 'tap';
  return `Playout draws every screen at its real size in Chrome and checks four things: anything you ${verb} is big enough to hit${sizes.length ? ` (${list(sizes)})` : ''}, no control sits under a camera or another spot the device keeps, text fits, and nothing is cut off. Controls whose size the platform sets, like switches and steppers, are left as they are.`;
}

/** What was measured, by name: "Measured on Web browser (1366 px)." `name(key)` names one "target/state". */
export const measuredText = (sizes, name) => (sizes?.length ? `Measured on ${list(sizes.map(name))}.` : '');

/**
 * What the check left out because it is not drawn yet, such as a device added after the drawing: the heading in place of
 * "Everything fits" and the sentence that says why. Null when everything shipped is drawn. `name(key)` names one "target/state".
 */
export function undrawnText(undrawn, name, issues = 0) {
  if (!undrawn?.length) return null;
  const names = undrawn.length > 3 ? plural(undrawn.length, 'screen size') : list(undrawn.map(name));
  const them = undrawn.length === 1 ? 'it' : 'them';
  return { title: issues ? null : `Not checked on ${names}`,
    body: `The drawing is behind the choices. It is not drawn for ${names}, so the check left ${them} out${issues ? '' : ' and passes nothing there'}. Lay it out again to check ${them}.` };
}

/** The issue in a short title and a sentence: what is wrong, where, by how much. */
export function issueText(layout, item) {
  const part = nameOf(layout, item.part);
  const screens = (item.screens ?? [item.screen]).map((id) => screenName(layout, id));
  const where = screens.length > 2 ? `${screens.slice(0, 2).join(', ')} and ${plural(screens.length - 2, 'other screen')}` : screens.join(' and ');
  const size = `${item.tap ?? 44} × ${item.tap ?? 44} ${item.unit ?? 'pt'}`;
  if (item.kind === 'tap') {
    const click = clicked(item.target);
    return { title: `${part} is too small to ${click ? 'click' : 'tap'}`,
      body: `It measures ${item.detail.split(',')[0].replace(/ tap target$/, '')}. ${click ? 'A pointer' : 'A finger'} needs ${size}. On ${where}.` };
  }
  if (item.kind === 'reserved') {
    // The device and pose matter here: the same screen is clear in another pose.
    const poses = (item.affected ?? [`${item.target}/${item.state}`]).map((key) => {
      const [target, state] = key.split('/');
      return `${DV.targets.find(({ id }) => id === target)?.name ?? target} ${shortLabel(target, state)}`;
    });
    const cutout = item.cutout ?? 'camera';
    return { title: `${part} is under the ${cutout}`, body: `The device keeps this spot for its ${cutout}, so ${part} cannot be ${clicked(item.target) ? 'clicked' : 'tapped'} there. On ${where}, ${list(poses)}.` };
  }
  if (item.kind === 'text') return { title: `${part}: the text does not fit`, body: `${item.detail}. On ${where}.` };
  return { title: `${part} is cut off`, body: `${item.detail}. On ${where}.` };
}
