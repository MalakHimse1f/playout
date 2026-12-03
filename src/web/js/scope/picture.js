// The small mock picture on a Scope card: the screen the card ships, or the chosen option's own miniature
// diagram when it changes no screen. `picture-model.js` says which; this file draws it and keeps it between
// repaints, so a card that moves or reprices does not draw its mock again.

import { drawnIn, frameEl, underFor } from '../decide/draw.js';
import { h } from '../ui.js';
import { scopePicture } from './picture-model.js';

const SIZE = { height: 84, maxWidth: 52 };

const flagWords = (flag) => String(flag ?? '').replaceAll('-', ' ');

function diagram(d) {
  const branches = [
    ...(d.effects ?? []).map((e) => ({ kind: 'effect', label: 'Effect', text: e.text })),
    ...(d.states ?? []).map((st) => ({ kind: 'state', label: st.s, text: st.text })),
  ].slice(0, 2);
  const compact = branches.length > 0;
  return h('div.sco-dia',
    h(`div.sco-dia-in${compact ? '.has-br' : ''}`,
      h('div.sco-dn.given', h('small', 'Given'), h('span', d.given)),
      h('i.sco-dw'),
      h('div.sco-dn.when', h('small', 'When'), h('span', d.when)),
      h('i.sco-dw'),
      h('div.sco-dn.then',
        h('b', d.rule),
        h('span', d.then),
        d.flags?.length ? h('div.sco-dflags', d.flags.slice(0, 2).map((f) => h('em', flagWords(f)))) : null),
      branches.length ? h(`i.sco-dfork${branches.length > 1 ? '.split' : ''}`) : null,
      branches.length ? h('div.sco-dbranches', branches.map((b) => h(`div.sco-db.${b.kind}`, h('small', b.label), h('span', b.text)))) : null));
}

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
        const drawing = p.type === 'diagram' ? diagram(p.diagram) : frameEl(p.target, p.state, p.screen, { ...SIZE, under: p.under, cls: 'sco-frame' });
        // the first picture arrives with its card; a changed one pops on its own
        have = { key: p.key, el: h(`div.sco-pic${have ? '.swapped' : ''}`, { attrs: { 'aria-hidden': 'true' } }, drawing) };
        kept.set(card.key, have);
      }
      el.prepend(have.el);
    },
  };
}
