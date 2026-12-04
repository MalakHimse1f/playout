import { h, icon, reducedMotion } from './ui.js';

function entries(root) {
  return [...root.querySelectorAll('.lbc[data-entry]:not([data-entry=""])')]
    .filter((el) => !el.closest('.dv-gone, [hidden]'));
}

function entryKey(el) {
  const region = el.closest('[data-region]')?.dataset.region;
  const component = el.dataset.libraryComponent ?? (el.dataset.libraryScrim ? `${el.dataset.libraryScrim}-scrim` : 'controls');
  return `${component}/${region}/${el.dataset.entry}`;
}

export const libraryEntryKeys = (root) => new Set(entries(root).map(entryKey));

export function playLibraryEntries(root, previous) {
  if (!root.isConnected || reducedMotion()) return;
  for (const el of entries(root)) {
    if (previous?.has(entryKey(el))) continue;
    el.classList.add('lbc-entering');
    const animation = el.getAnimations().find((a) => a.animationName === 'library-entry');
    if (!animation) {
      el.classList.remove('lbc-entering');
      continue;
    }
    animation.currentTime = 0;
    const settle = () => el.classList.remove('lbc-entering');
    animation.finished.then(settle, settle);
  }
}

export function libraryReplay(onclick) {
  return h('button.btn.sm.lb-replay', { type: 'button', hidden: true, onclick }, icon('replay'), 'Replay entry');
}
