// The chooser of a backlog question to link a feature decision to (PL-109, PL-172): one radio group of the Open,
// unlinked D-NN files of the feature's item. A pick marks the buttons in place, so focus stays on it; the arrow keys
// move the pick and the focus together, round the ends. A file whose title is close to the decision's
// (similarQuestion) is suggested: listed first, picked first and tagged, and linked only once the person confirms.

import { similarQuestion } from '/core/backlog.js';
import { h } from '../ui.js';

const STEP = { ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1 };

/**
 * linkChooser(decision, choices) → { el, picked(), suggested }. `choices`: [{ item, d }] as Decide's linked list
 * gives them. `picked()` is the D-NN picked now; `suggested` the D-NN of the suggested file, or null.
 */
export function linkChooser(decision, choices) {
  const similar = similarQuestion(decision, choices.map((c) => c.d));
  const list = similar ? [...choices.filter((c) => c.d === similar), ...choices.filter((c) => c.d !== similar)] : choices;
  let picked = list[0]?.d.id;
  const buttons = list.map(({ item, d: f }, i) => h('button.dc-lopt', { type: 'button', attrs: { role: 'radio' }, onclick: () => pickAt(i) },
    h('b', `${item.id} ${f.id}`), h('span', f.title || f.question), f === similar ? h('span.tag', 'Similar title') : null));
  const mark = () => buttons.forEach((b, i) => {
    const on = list[i].d.id === picked;
    b.classList.toggle('on', on);
    b.setAttribute('aria-checked', String(on));
    b.tabIndex = on ? 0 : -1;
  });
  const pickAt = (i) => { picked = list[i].d.id; mark(); buttons[i].focus(); };
  const el = h('div.dc-lopts.dc-linkpick', {
    attrs: { role: 'radiogroup', 'aria-label': 'Open backlog questions' },
    onkeydown: (e) => {
      if (!STEP[e.key] || !buttons.length) return;
      e.preventDefault();
      const at = buttons.indexOf(document.activeElement);
      pickAt(((at < 0 ? list.findIndex((c) => c.d.id === picked) : at) + STEP[e.key] + buttons.length) % buttons.length);
    },
  }, buttons);
  mark();
  return { el, picked: () => picked, suggested: similar?.id ?? null };
}
