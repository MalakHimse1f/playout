// One scenario in the feature frame: a quiet button in the top bar that shows the single decision, its price
// in the project's unit, and the way to the ready check; and, when more work turns up, the full feature path.
// Registered through the frame extension seam; see docs/design/remaining-gaps/wiring/small-changes.md.

import { isSingle, registerSingleSliceCore, singleReadyLines, singleSummary } from '/core/single-slice.js';
import { registerFrameExtension, unregisterFrameExtension } from './frame.js';
import { ensureGapStyle, registerGapApi } from './backlog/gap.js';
import { h, icon, toast } from './ui.js';

export const ensureSmallChangesStyle = ensureGapStyle;

const priceWords = (sum) => (sum.allowance ? `${sum.size.label} of ${sum.allowance.label}` : sum.size.label);

/** The sheet's body: the scenario, the options with their prices, the size against the allowance, the ready line. */
export function singleSheet(record, settings, { ready = [], onFullPath, onCheck } = {}) {
  const sum = singleSummary(record, settings);
  const line = singleReadyLines(record)[0];
  const allowance = ready.find((l) => l.id === 'allowance');
  const d = sum.decision;
  const s = sum.scenario;
  return h('div.sg',
    h('section',
      h('h5', d ? 'The decision' : 'The scenario'),
      d || s ? h('dl.sg-gw',
        h('dt', 'Given'), h('dd', s?.given ?? d.given),
        h('dt', 'When'), h('dd', s?.when ?? d.when),
        h('dt', 'Then'), h('dd', s?.then ?? 'Not chosen yet')) : h('p', 'Research writes the one decision first.')),
    sum.options.length ? h('section',
      h('h5', 'Options and price'),
      h('div.sg-opts', sum.options.map((o) => h(`div.sg-opt${o.chosen ? '.on' : ''}`,
        h('b', o.name), h('em', o.price.label), h('span', o.then),
        o.chosen ? h('small', 'Chosen') : o.proposed ? h('small', 'Proposed') : null)))) : null,
    h('section',
      h('h5', 'Size'),
      h(`div.sg-size${sum.fits ? '' : '.over'}`, h('span', sum.allowance ? 'Against the allowance' : 'No allowance is set'), h('b', priceWords(sum))),
      sum.fits ? null : h('p.bl-after', `${sum.over.label} over. A one-scenario change is never cut: grant an exception, choose a smaller option, or use the full feature path.`)),
    h('section',
      h('h5', 'Ready check'),
      h('ul.sg-lines',
        line ? h(`li${line.pass ? '.ok' : ''}`, h('i'), h('span', line.label, h('small', line.detail))) : null,
        allowance ? h(`li${allowance.pass ? '.ok' : ''}`, h('i'), h('span', allowance.label, h('small', allowance.detail))) : null)),
    sum.shape.outgrown && !record.handoff ? h('section.sg-more',
      h('p', 'More work turned up than one scenario holds. The full feature path keeps every choice and adds Scope and slices.'),
      h('button.btn.sm', { type: 'button', onclick: onFullPath }, 'Use full feature path')) : null,
    h('div.sg-foot',
      h('button.btn.pri', { type: 'button', onclick: onCheck }, 'Check readiness'),
      !sum.shape.outgrown && !record.handoff ? h('button.btn', { type: 'button', onclick: onFullPath }, 'Use full feature path') : null));
}

function frameExtension({ top, drawer, state, actions, go }) {
  const slot = top.querySelector('.top-r');
  if (!slot) return undefined;
  const button = h('button.sg-btn', { type: 'button', hidden: true, attrs: { 'aria-haspopup': 'dialog' } });
  slot.prepend(button);
  ensureGapStyle();

  const open = () => {
    const s = state.get();
    const record = s.feature?.record;
    if (!record) return;
    const settings = s.project?.settings ?? {};
    drawer.open({
      title: 'One scenario',
      sub: record.brief?.origin ? `Opened from work order ${record.brief.origin.order} of ${record.brief.origin.feature}` : 'A fix or a small improvement, without Scope',
      body: singleSheet(record, settings, {
        ready: s.view?.ready ?? [],
        onCheck: () => { drawer.close(); go('spec'); },
        onFullPath: async () => {
          const done = await actions.applyOp('useFullPath', 'More work turned up than one scenario holds');
          if (done) { drawer.close(); toast('Moved to the full feature path. Every choice was kept.'); }
        },
      }),
    });
  };
  button.addEventListener('click', open);

  const paint = () => {
    const s = state.get();
    const record = s.feature?.record;
    const single = Boolean(record && isSingle(record));
    button.hidden = !single;
    if (!single) return;
    const sum = singleSummary(record, s.project?.settings ?? {});
    button.classList.toggle('warn', !sum.fits || !sum.shape.ok && Boolean(record.stage?.decisions));
    button.replaceChildren(icon('doc'), h('span', 'One scenario'), sum.decision || sum.scenario ? h('em', sum.size.label) : null);
    button.title = `One scenario, ${priceWords(sum)}. Show the decision and its price`;
    button.setAttribute('aria-label', button.title);
  };
  const off = state.select((s) => [s.feature?.record, s.project?.settings], paint);
  paint();
  return () => { off?.(); button.remove(); };
}

let registered = false;
/** Registers the core checks, api.gaps and the frame button. Call once before the first frame mounts. */
export function registerSmallChangesWeb() {
  registerSingleSliceCore();
  registerGapApi();
  registerFrameExtension('single-slice', frameExtension);
  registered = true;
}

export function unregisterSmallChangesWeb() {
  unregisterFrameExtension('single-slice');
  registered = false;
}

export const smallChangesWebRegistered = () => registered;
