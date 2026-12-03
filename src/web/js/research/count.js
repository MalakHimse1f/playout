// The end of the research document: a count of what research found and what is left to decide.
// `count-model.js` does the counting; this file draws it. It arrives once, when it is scrolled into view,
// and stands still on the repaints after that.

import { h, reducedMotion } from '../ui.js';
import { researchCount } from './count-model.js';

const tile = (n, text, i) => h('li.rsc-in', { style: { '--i': i } }, h('b', String(n)), h('span', text));
const share = (flex, cls) => h(`i${cls}`, { style: { flex: String(flex) } });

function split(c) {
  const need = !c.open ? 'all of yours are answered' : c.open === c.yours ? `${c.yours} need you` : `${c.open} of yours still need you`;
  return h('div.rsc-in', { style: { '--i': 4 } },
    h('div.rsc-split', { 'aria-hidden': 'true' }, c.settled ? share(c.settled, '.rsc-conv') : null, c.yours ? share(c.yours, '.rsc-yours') : null),
    h('p.rsc-key', h('span', `${c.settled} already answered by your code and conventions`), h('b', need)));
}

const yours = (c) => h('ol.rsc-list', c.decisions.map((d, i) => h(`li.rsc-in${d.chosen ? '.done' : ''}`, { style: { '--i': 5 + Math.min(i, 8) } },
  h('i', String(i + 1)), h('span', d.title), h('em', `${d.kind === 'system' ? 'diagram' : 'screen'}, ${d.chosen ? 'decided' : 'open'}`))));

function build(c) {
  return h('section.rsc', { id: 'rs-left', data: { sec: 'left' } },
    h('h2', 'What is left to decide'),
    h('div.rsc-card',
      h('p.rsc-n.rsc-in', { style: { '--i': 0 } }, c.headline),
      h('ul.rsc-found',
        tile(c.found.findings, c.found.findings === 1 ? 'finding' : 'findings', 1),
        tile(c.found.components, c.found.components === 1 ? 'component known' : 'components known', 2),
        tile(c.found.conventions, c.found.conventions === 1 ? 'project convention' : 'project conventions', 3),
        tile(c.settled, 'settled by convention', 4)),
      c.total ? split(c) : null,
      c.decisions.length ? yours(c) : null,
      h('p.rsc-left.rsc-in', { style: { '--i': 6 } }, c.facts.line && c.total ? `${c.facts.line} ` : '', c.left)));
}

/** createResearchCount() → { section(view) }: the section to put at the end of the document, or null. */
export function createResearchCount() {
  let shown = null; // what has already arrived in front of the reader
  let watch = null;
  return {
    section(view) {
      watch?.disconnect();
      const c = researchCount(view);
      if (!c) return null;
      const el = build(c);
      const key = `${c.headline}|${c.left}`;
      if (key === shown || reducedMotion()) el.classList.add('on', 'still');
      else {
        watch = new IntersectionObserver((entries) => {
          if (!entries.some((e) => e.isIntersecting)) return;
          shown = key;
          el.classList.add('on');
          watch.disconnect();
        }, { threshold: 0.15 });
        watch.observe(el);
      }
      return el;
    },
  };
}
