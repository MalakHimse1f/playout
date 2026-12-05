// A person's own words (a brief, an answer, a comment, a note) that name a full path on this Mac: the words are kept
// as written, but the person is told while writing that they are shared with the project, where other Macs may not
// have that folder (section 5).
import { machinePathsIn } from '/core/folders.js';
import { clear, h } from './ui.js';

let made = 0;

/** The warning for `field` (a textarea or input), true to its words however they change. Place it under the field. */
export function pathWarning(field) {
  const id = `path-warn-${++made}`;
  const warn = h('p.bl-warn-box.path-warn', { id, hidden: true, attrs: { role: 'status' } });
  field.setAttribute('aria-describedby', [field.getAttribute('aria-describedby'), id].filter(Boolean).join(' '));
  let shown = null;
  const paint = () => {
    const found = [...new Set(machinePathsIn(field.value))];
    // Only a change in the paths named redraws, so a screen reader hears the warning once, not on every key.
    const key = found.join('\n');
    if (key === shown) return;
    shown = key;
    warn.hidden = !found.length;
    if (found.length) {
      clear(warn, h('i.bl-warn-m', '!'), h('span', h('b', 'This names a full path on this Mac: ', found.flatMap((p, i) => [i ? ', ' : '', h('code', p)]), '. '),
        'It is saved as you wrote it and shared with the project, where other Macs may not have it.'));
    }
  };
  // Any change: typing, pasting or dropping, and words set by code (a restored draft, a copy kept in step, a cleared field).
  const { get, set } = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value');
  Object.defineProperty(field, 'value', { configurable: true, get() { return get.call(this); }, set(text) { set.call(this, text); paint(); } });
  field.addEventListener('input', paint);
  paint();
  return warn;
}
