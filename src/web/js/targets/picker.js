// Per-feature target picker (SPEC.md 7.12, 7.14, 7.15; prototype lines 3997, 4007, 4370, 4394-4396).
// Lets a person switch project targets on or off for this feature (Brief, Platforms fact, Layout)
// and ask engineering to price a platform the app does not ship to yet.

import * as R from '/core/record.js';
import { deviceName, featureTargetIds, groupedFeatureTargets, projectTargets, targetsAnswerNote, unshippedDevices } from '/core/targets.js';
import { disclosure } from '../controls.js';
import { h, plural, toast } from '../ui.js';

/** Why the devices cannot be changed here, or null when they can. A lead acts for product (the server's rule). */
function lockedWhy(record, seat) {
  if (record?.handoff) return 'Devices are locked after hand-off';
  if (seat === 'agent') return 'Agents do not change the devices';
  return null;
}

// The device last left out from the Layout rail, as "feature:device": its row says so and offers Undo until the
// person switches a device again. Leaving a device out keeps its drawings, so switching it back brings it back as it was.
let justOff = null;

/** Puts a device that was just left out back in: the targets as they were before. */
async function undoOff(actions, settings, before, id) {
  justOff = null;
  const updated = await actions.applyOp('setTargets', before);
  if (updated) toast(switched(updated, settings, id, true) ?? `${deviceName(id)} is back in this feature.`, { quiet: true });
  return updated;
}

/**
 * PL-171: read from the record that came back, null when device `id` ended up switched as asked (`on`), else a
 * sentence saying it did not and why.
 */
function switched(updated, settings, id, on) {
  const now = featureTargetIds(updated, settings, R.effects);
  if (now.includes(id) === on) return null;
  const name = deviceName(id);
  if (on && !projectTargets(settings).some((t) => t.id === id)) return `${name} did not switch on. This app does not ship to it.`;
  return `${name} ${on ? 'did not switch on' : 'is still in this feature'}. This feature ships to ${now.map(deviceName).join(', ')}.`;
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
  if (!updated) { justOff = null; return null; }
  const missed = switched(updated, settings, id, !isOn);
  if (missed) {
    justOff = null;
    toast(missed, { quiet: true });
  } else if (isOn) {
    toast(`Left ${deviceName(id)} out of this feature.`, { quiet: true, ms: 8000, action: { label: 'Undo', on: () => undoOff(actions, settings, active, id) } });
  } else toast(`Added ${deviceName(id)} to this feature.`, { quiet: true });
  return updated;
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
      h('span.tp-ex-n', h('b', d.name), h('small', `${d.platform} · ${plural(d.states, 'pose')}`)),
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
      h('span.tp-sum', `${plural(active.length, 'device')}, ${plural(totalStates, 'pose')}`)),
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
        h('small', [t.min_os, t.states.length ? plural(t.states.length, 'pose') : null].filter(Boolean).join(' · '))))))))),
    unshippedSection({ record, settings, actions, readOnly: locked }));
}

/**
 * Device switches for the Platforms fact card in Decide (prototype .fa-tg / .fa-t, lines 4370 & 4394-4396), under the
 * fact's answers: two-column grid of the feature's own devices with oldest OS version, and unshipped disclosure.
 * PL-171: numbers 1..N pick the fact's answer, as on every fact card, so the switches carry none.
 */
export function factTargetPicker(env) {
  const record = env.record();
  const settings = env.settings();
  const why = lockedWhy(record, env.seat());
  const locked = Boolean(why);
  const groups = groupedFeatureTargets(record, settings, R.effects);
  const items = groups.flatMap((g) => g.targets.map((t) => ({ ...t, platform: g.name })));
  // PL-171 review: one sentence ties the switches to the answer above them, as featureTargetIds decides between them.
  const own = Array.isArray(record.targets) && projectTargets(settings).some((t) => record.targets.includes(t.id));

  return h('div.tp-fact',
    h('div.tp-fh',
      h('small.tp-k', 'Devices for this feature'),
      h('small.tp-fp', { attrs: { id: 'tp-fact-why' } }, own
        ? 'Picked for this feature, so they win over the answer above.'
        : 'They follow the answer above until you switch one.')),
    h('div.fa-tg', { attrs: { role: 'group', 'aria-label': 'Devices this feature ships to', 'aria-describedby': 'tp-fact-why' } }, items.map((t) => h(`button.fa-t${t.on ? '.on' : ''}`, {
      type: 'button',
      disabled: locked,
      data: { target: t.id },
      attrs: { 'aria-pressed': String(t.on) },
      title: locked ? why : `${t.on ? 'Leave out' : 'Include'} ${t.name}`,
      onclick: () => toggleFeatureTarget({ record, settings, actions: env.actions, id: t.id }),
    },
    h('i'),
    h('span.fa-tn', h('b', t.name), t.min_os ? h('small', t.min_os) : null)))),
    unshippedSection({ record, settings, actions: env.actions, readOnly: locked }));
}

/**
 * Summary lines of what the selected targets set (for the Platforms fact card and inspector), noting when the
 * feature's own devices keep fact `factId`'s answer from changing them.
 */
export function factTargetEffects(record, settings, factId) {
  const active = featureTargetIds(record, settings, R.effects);
  const shipped = projectTargets(settings);
  const off = shipped.filter((t) => !active.includes(t.id));
  const states = shipped.filter((t) => active.includes(t.id)).reduce((n, t) => n + t.states.length, 0);
  const lines = [
    `Layout draws ${plural(active.length, 'device')} in ${plural(states, 'pose')}.`,
    'Each device follows its own platform rules and SDK components.',
  ];
  if (off.length) lines.push(`Left out of this feature: ${off.map((t) => deviceName(t.id)).join(', ')}.`);
  const note = targetsAnswerNote(record, settings, R.effects, factId);
  if (note) lines.push(note);
  return lines;
}

/**
 * Device switches for the Layout left pane (prototype lines 3997 & 4007):
 * switching a device off removes it from the board, the check, and the spec.
 */
export function layoutDeviceSwitches({ record, settings, actions, closeTarget = null, onSelectDevice = null, title = 'Devices' }) {
  const shipped = projectTargets(settings);
  if (!shipped.length) return null;
  const active = new Set(featureTargetIds(record, settings, R.effects));
  const locked = Boolean(record?.handoff);

  return h('div.ly-devs',
    h('h4', title),
    h('div.lytg', shipped.map((t) => {
      const on = active.has(t.id);
      const name = deviceName(t.id);
      const statesText = [t.min_os, plural(t.states.length, 'pose')].filter(Boolean).join(' · ');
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
          h('span', 'Left out of the canvas, the check and the spec. Its drawings are kept.'),
          h('button.btn.sm', {
            type: 'button', data: { k: `dev-undo:${t.id}`, keepOpen: '' },
            onclick: () => undoOff(actions, settings, [...active, t.id], t.id),
          }, 'Undo')) : null);
    })));
}
