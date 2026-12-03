// The small mock picture on a Scope card: the screen the card ships, or a three-box diagram when it
// changes no screen. `picture-model.js` says which; this file draws it and keeps it between repaints,
// so a card that moves or reprices does not draw its mock again.

import { drawnIn, frameEl, underFor } from '../decide/draw.js';
import { h } from '../ui.js';
import { scopePicture } from './picture-model.js';

const SIZE = { height: 84, maxWidth: 52 };

const diagram = () => h('div.sco-dia', h('i'), h('b'), h('i'), h('b'), h('i'));

/** createScopePictures() → { into(cardEl, card, record, settings) }: call after the card has been filled. */
export function createScopePictures() {
  const kept = new Map(); // card key → { key, el }
  return {
    into(el, card, record, settings) {
      const p = scopePicture({ record, settings, card, draw: { drawnIn, underFor } });
      el.classList.toggle('has-pic', Boolean(p));
      if (!p) { kept.delete(card.key); return; }
      let have = kept.get(card.key);
      if (have?.key !== p.key) {
        const drawing = p.type === 'diagram' ? diagram() : frameEl(p.target, p.state, p.screen, { ...SIZE, under: p.under, cls: 'sco-frame' });
        // the first picture arrives with its card; a changed one pops on its own
        have = { key: p.key, el: h(`div.sco-pic${have ? '.swapped' : ''}`, { attrs: { 'aria-hidden': 'true' } }, drawing) };
        kept.set(card.key, have);
      }
      el.prepend(have.el);
    },
  };
}
