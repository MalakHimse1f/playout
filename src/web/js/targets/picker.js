// Per-feature target picker (SPEC.md 7.12, 7.14, 7.15; prototype lines 3997, 4007, 4370, 4394-4396).
// Lets a person switch project targets on or off for this feature (Brief, Platforms fact, Layout)
// and ask engineering to price a platform the app does not ship to yet.

import * as R from '/core/record.js';
import { deviceName, featureTargetIds, groupedFeatureTargets, projectTargets, unshippedDevices } from '/core/targets.js';
import { disclosure } from '../controls.js';
import { h, plural, toast } from '../ui.js';

/** Why the devices cannot be changed here, or null when they can. Leadership reads along. */
function lockedWhy(record, seat) {
  if (record?.handoff) return 'Devices are locked after hand-off';
  if (seat === 'lead') return 'Leadership reads along. Switch to product or engineering to change the devices.';
  if (seat === 'agent') return 'Agents do not change the devices';
  return null;
}

// The device last left out from the Layout rail, as "feature:device": its row says so and offers Undo until the
// person switches a device again. Leaving a device out keeps its drawings, so switching it back brings it back as it was.
let justOff = null;

/** Puts a device that was just left out back in: the targets as they were before. */
async function undoOff(actions, before, id) {
  justOff = null;
  const updated = await actions.applyOp('setTargets', before);
  if (updated) toast(`${deviceName(id)} is back in this feature.`, { quiet: true });
  return updated;
}

/** Toggles one target id on or off for the open feature. Keeps at least one target on. */
export async function toggleFeatureTarget({ record, settings, actions, id, blockOff = null }) {
  const active = featureTargetIds(record, settings, R.effects);
  const isOn = active.includes(id);
  if (isOn && active.length < 2) {
    toast('A feature needs at least one target.', { quiet: true });
    return null;
  }
  if (isOn && blockOff) {
    toast(blockOff, { quiet: true });
    return null;
  }
  const next = isOn ? active.filter((x) => x !== id) : [...active, id];
  // Noted before the change goes out: the rail redraws as soon as the feature does.
  justOff = isOn ? `${record.id}:${id}` : null;
  const updated = await actions.applyOp('setTargets', next);
  if (!updated) justOff = null;
  if (updated && isOn) {
    toast(`Left ${deviceName(id)} out of this feature.`, { quiet: true, ms: 8000, action: { label: 'Undo', on: () => undoOff(actions, active, id) } });
  } else if (updated) toast(`Added ${deviceName(id)} to this feature.`, { quiet: true });
  return updated;
}

/** Toggles the Nth project target (0-based), for keyboard shortcuts 1..9 on the Platforms fact. */
export async function toggleTargetByIndex(env, index) {
  const settings = env.settings();
  const record = env.record();
  const shipped = projectTargets(settings);
  const target = shipped[index];
  if (!target || record.handoff) return false;
  await toggleFeatureTarget({ record, settings, actions: env.actions, id: target.id });
  return true;
}

/**
 * Unshipped platforms behind a disclosure: a feature cannot ship to one the app does not support
 * without asking engineering to price it (SPEC.md 7.15).
 */
function unshippedSection({ record, settings, actions, readOnly }) {
  const others = unshippedDevices(settings);
  if (!others.length) return null;
  const requested = new Set((record.targetRequests ?? []).map((r) => r.target));
  const list = h('div.tp-extra', others.map((d) => {
    const asked = requested.has(d.id);
    return h('div.tp-ex-row',
      h('span.tp-ex-n', h('b', d.name), h('small', `${d.platform} · ${plural(d.states, 'state')}`)),
      h('span.tag', asked ? 'asked' : 'needs engineering'),
      !readOnly && !asked
        ? h('button.btn.sm', {
          type: 'button',
          data: { askTarget: d.id },
          onclick: async () => {
            const ok = await actions.applyOp('requestTarget', d.id);
            if (ok) toast(`Asked engineering to price adding ${d.name}.`, { quiet: true });
          },
        }, 'Ask engineering')
        : null);
  }));
  return disclosure({
    key: 'tp-unshipped',
    cls: 'tp-more',
    summary: h('span', 'Not shipped by this app yet ', h('em.tp-more-c', `(${others.length})`)),
    body: [h('p.tp-more-p', 'Adding a new platform is engineering work. Ask engineering to price it before designing for it.'), list],
  });
}

/**
 * Target picker for the Brief card: platforms grouped by OS family with oldest OS version,
 * checkboxes to leave a target out of this feature, and a disclosure for unshipped platforms.
 */
export function briefTargetPicker({ record, settings, actions, readOnly = false, seat = null }) {
  const why = lockedWhy(record, seat) ?? (readOnly ? 'Read only' : null);
  const locked = Boolean(why);
  const groups = groupedFeatureTargets(record, settings, R.effects);
  if (!groups.length) return null;
  const active = featureTargetIds(record, settings, R.effects);
  const totalStates = groups.flatMap((g) => g.targets).filter((t) => t.on).reduce((n, t) => n + t.states.length, 0);

  return h('div.tp-brief', { attrs: { 'aria-label': 'Targets for this feature' } },
    h('div.tp-h',
      h('span.tp-k', 'Ships to'),
      h('span.tp-sum', `${plural(active.length, 'device')}, ${plural(totalStates, 'state')}`)),
    h('div.tp-groups', groups.map((g) => h('div.tp-group',
      h('span.tp-gname', g.name),
      h('div.tp-devs', g.targets.map((t) => h(`button.tp-dev${t.on ? '.on' : ''}`, {
        type: 'button',
        disabled: locked,
        data: { target: t.id },
        attrs: { 'aria-pressed': String(t.on) },
        title: locked ? why : t.on ? `Leave ${t.name} out of this feature` : `Include ${t.name} in this feature`,
        onclick: () => toggleFeatureTarget({ record, settings, actions, id: t.id }),
      },
      h(`i.box${t.on ? '.on' : ''}`),
      h('span.tp-dn',
        h('b', t.name),
        h('small', [t.min_os, t.states.length ? plural(t.states.length, 'state') : null].filter(Boolean).join(' · '))))))))),
    seat === 'lead' && !record?.handoff ? h('p.tp-lock', why) : null,
    unshippedSection({ record, settings, actions, readOnly: locked }));
}

/**
 * Target picker for the Platforms fact card in Decide (prototype .fa-tg / .fa-t, lines 4370 & 4394-4396).
 * Two-column grid of toggleable devices with number shortcuts 1..N, oldest OS version, and unshipped disclosure.
 */
export function factTargetPicker(env) {
  const record = env.record();
  const settings = env.settings();
  const why = lockedWhy(record, env.seat());
  const locked = Boolean(why);
  const groups = groupedFeatureTargets(record, settings, R.effects);
  const items = groups.flatMap((g) => g.targets.map((t) => ({ ...t, platform: g.name })));

  return h('div.tp-fact',
    h('div.fa-tg', { attrs: { role: 'group', 'aria-label': 'Devices this feature ships to' } }, items.map((t) => h(`button.fa-t${t.on ? '.on' : ''}`, {
      type: 'button',
      disabled: locked,
      data: { target: t.id },
      attrs: { 'aria-pressed': String(t.on) },
      title: locked ? why : `${t.on ? 'Leave out' : 'Include'} ${t.name} (${t.index + 1})`,
      onclick: () => toggleFeatureTarget({ record, settings, actions: env.actions, id: t.id }),
    },
    h('i'),
    h('span.fa-tn', h('b', t.name), t.min_os ? h('small', t.min_os) : null),
    h('em', String(t.index + 1))))),
    env.seat() === 'lead' && !record.handoff ? h('p.tp-lock', why) : null,
    unshippedSection({ record, settings, actions: env.actions, readOnly: locked }));
}

/**
 * Summary lines of what the selected targets set (for the Platforms fact card and inspector).
 */
export function factTargetEffects(record, settings) {
  const active = featureTargetIds(record, settings, R.effects);
  const shipped = projectTargets(settings);
  const off = shipped.filter((t) => !active.includes(t.id));
  const states = shipped.filter((t) => active.includes(t.id)).reduce((n, t) => n + t.states.length, 0);
  const lines = [
    `Layout draws ${plural(active.length, 'device')} in ${plural(states, 'state')}.`,
    'Each device follows its own platform rules and SDK components.',
  ];
  if (off.length) lines.push(`Left out of this feature: ${off.map((t) => deviceName(t.id)).join(', ')}.`);
  return lines;
}

/**
 * Device switches for the Layout left pane (prototype lines 3997 & 4007):
 * switching a device off removes it from the board, the check, and the spec.
 */
export function layoutDeviceSwitches({ record, settings, actions, closeTarget = null, onSelectDevice = null }) {
  const shipped = projectTargets(settings);
  if (!shipped.length) return null;
  const active = new Set(featureTargetIds(record, settings, R.effects));
  const locked = Boolean(record?.handoff);

  return h('div.ly-devs',
    h('h4', 'Devices'),
    h('div.lytg', shipped.map((t) => {
      const on = active.has(t.id);
      const name = deviceName(t.id);
      const statesText = [t.min_os, plural(t.states.length, 'state')].filter(Boolean).join(' · ');
      const slip = !on && !locked && justOff === `${record.id}:${t.id}`;
      return h(`div.lytr${on ? '' : '.off'}${closeTarget === t.id ? '.on' : ''}${slip ? '.slip' : ''}`, { data: { device: t.id } },
        h('button.sw-t', {
          type: 'button',
          disabled: locked,
          data: { k: `dev-sw:${t.id}`, keepOpen: '' },
          attrs: { role: 'switch', 'aria-checked': String(on), 'aria-label': name },
          title: locked ? 'Targets are locked after hand-off' : on ? `Leave ${name} out of this feature` : `Include ${name} in this feature`,
          onclick: () => toggleFeatureTarget({
            record, settings, actions, id: t.id,
            blockOff: closeTarget === t.id ? 'Leave the close-up to remove this device.' : null,
          }),
        }),
        h('button.lytn', {
          type: 'button',
          disabled: !on || !onSelectDevice,
          data: { k: `dev-pick:${t.id}` },
          onclick: () => on && onSelectDevice?.(t.id),
        }, h('strong', name), h('span', on ? statesText : 'Off for this feature')),
        slip ? h('div.lytr-undo', { attrs: { role: 'status' } },
          h('span', 'Left out of the board, the check and the spec. Its drawings are kept.'),
          h('button.btn.sm', {
            type: 'button', data: { k: `dev-undo:${t.id}`, keepOpen: '' },
            onclick: () => undoOff(actions, [...active, t.id], t.id),
          }, 'Undo')) : null);
    })));
}
