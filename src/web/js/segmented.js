// Keep the original choices in layout so their full width stays measurable in either form.
import { picker } from './controls.js';
import { h } from './ui.js';

const tracks = '.seg, .steps';
const choices = 'button:not(.seg-pick), a[href]';
const selected = '.on, [aria-current]:not([aria-current="false"]), [aria-checked="true"], [aria-pressed="true"], [aria-selected="true"]';
const disabled = ':disabled, [aria-disabled="true"]';
const boxWidth = (el) => parseFloat(getComputedStyle(el).width);
const tabRoles = new Set(['radiogroup', 'tablist']);

function fitTrack(track) {
  const role = track.getAttribute('role');
  let trigger;
  let signature;
  let buttons = [];
  let observed = [];

  function showTabs() {
    trigger?.closePicker();
    trigger?.remove();
    trigger = null;
    track.classList.remove('seg-compact');
    if (tabRoles.has(role)) track.setAttribute('role', role);
  }

  function fit() {
    if (!track.offsetWidth) return;
    buttons = [...track.children].filter((el) => el.matches(choices) && el.offsetWidth);
    if (buttons.length !== observed.length || buttons.some((button, i) => button !== observed[i])) {
      for (const button of observed) resize.unobserve(button);
      for (const button of buttons) resize.observe(button);
      observed = buttons;
    }
    const css = getComputedStyle(track);
    const needed = buttons.reduce((sum, button) => sum + boxWidth(button), 0)
      + Math.max(0, buttons.length - 1) * (parseFloat(css.columnGap) || 0)
      + parseFloat(css.paddingLeft) + parseFloat(css.paddingRight)
      + parseFloat(css.borderLeftWidth) + parseFloat(css.borderRightWidth);
    const current = buttons.find((button) => button.matches(selected));
    const held = document.activeElement;
    const hadPickerFocus = trigger === held || trigger?.hasPickerFocus();
    if (!buttons.length || needed <= boxWidth(track) + 0.1) {
      if (!trigger) return;
      showTabs();
      const target = current && !current.matches(disabled) ? current : buttons.find((button) => !button.matches(disabled));
      if (hadPickerFocus) target?.focus({ preventScroll: true });
      return;
    }

    const label = track.getAttribute('aria-label') ?? track.dataset.label ?? track.previousElementSibling?.textContent.trim() ?? 'Options';
    const options = buttons.map((button, id) => {
      const status = button.querySelector('.mk')?.dataset.s;
      // A mark may word its status (data-say, frame.js): the picker says those words.
      const say = button.querySelector('.mk')?.dataset.say;
      const name = button.getAttribute('aria-label') ?? [...button.childNodes].map((node) => node.textContent.trim()).filter(Boolean).join(' ');
      return { id, name, disabled: button.matches(disabled), status, say };
    });
    const value = buttons.indexOf(current);
    const next = JSON.stringify([label, options, value, current?.dataset.k]);
    if (next === signature && trigger?.parentNode === track) return;
    signature = next;
    trigger?.closePicker();
    trigger?.remove();
    trigger = picker(current?.dataset.k, label, options, value, (id) => buttons[id]?.click(), {
      cls: 'seg-pick', placeholder: label, disabled: options.every((option) => option.disabled),
      mark: (option) => option.status && h('i.mk', { data: { s: option.status === 'empty' ? 'unavailable' : option.status }, attrs: { 'aria-hidden': 'true' } }),
      describe: (option) => option.status === 'empty' ? 'Unavailable' : option.say || option.status,
    });
    trigger.dataset.keepOpen = '';
    // A track may ask that a status on any other option shows on the closed picker too (data-flag="needs you").
    const flag = track.dataset.flag;
    if (flag && options.some((option) => option.id !== value && option.status === flag)) {
      trigger.insertBefore(h('i.mk.seg-flag', { data: { s: flag }, attrs: { 'aria-hidden': 'true' } }), trigger.lastElementChild);
      if (track.dataset.flagSay) { trigger.title = track.dataset.flagSay; trigger.setAttribute('aria-description', track.dataset.flagSay); }
    }
    track.append(trigger);
    track.classList.add('seg-compact');
    if (tabRoles.has(role)) track.setAttribute('role', 'group');
    if (hadPickerFocus || buttons.includes(held)) trigger.focus({ preventScroll: true });
  }

  let frame = 0;
  const refresh = () => { if (!frame) frame = requestAnimationFrame(() => { frame = 0; fit(); }); };
  const resize = new ResizeObserver(refresh);
  const mutations = new MutationObserver(refresh);
  resize.observe(track);
  mutations.observe(track, { subtree: true, childList: true, characterData: true, attributes: true,
    attributeFilter: ['class', 'disabled', 'hidden', 'aria-label', 'aria-current', 'aria-checked', 'aria-disabled', 'aria-pressed', 'aria-selected', 'data-s', 'data-say'] });
  refresh();
  return () => { resize.disconnect(); mutations.disconnect(); cancelAnimationFrame(frame); showTabs(); };
}

/** Applies to each segmented control, including controls mounted later in a sheet or dialog. */
export function installSegmentedControls() {
  const watched = new Map();
  const watch = (track) => { if (track.isConnected && !watched.has(track)) watched.set(track, fitTrack(track)); };
  document.querySelectorAll(tracks).forEach(watch);
  const changes = new MutationObserver((records) => {
    let removed = false;
    for (const record of records) {
      removed ||= record.removedNodes.length > 0;
      for (const el of record.addedNodes) {
        if (el.nodeType !== Node.ELEMENT_NODE) continue;
        if (el.matches(tracks)) watch(el);
        el.querySelectorAll(tracks).forEach(watch);
      }
    }
    if (removed) for (const [track, stop] of watched) {
      if (!track.isConnected) { stop(); watched.delete(track); }
    }
  });
  changes.observe(document.body, { childList: true, subtree: true });
}
