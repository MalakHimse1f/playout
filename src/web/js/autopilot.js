// Concept autopilot on the Brief canvas (PL-181): that it works, the steps it has done, what it answered for the person,
// and, once it ends, the way into the concepts canvas (PL-182). What it does now and its Stop are Agent activity's,
// the one place that lists the job (PL-237): while it runs the card offers Show in Agent activity.
import { h, icon, spinner } from './ui.js';

const HEADS = {
  running: () => 'Autopilot is working',
  stopping: () => 'Stopping autopilot',
  done: (run) => `${run.concepts.length} concept${run.concepts.length === 1 ? '' : 's'} ready`,
  stopped: () => 'Autopilot stopped',
  failed: () => 'Autopilot could not finish',
};

/**
 * @param {object|null} run the feature's autopilot run: run.json plus `concepts` (src/server/autopilot.js readAutopilot)
 * @param {{ running: boolean, stopping?: boolean, onShow: Function, fileUrl: (path: string) => string, conceptsUrl: string, error?: string }} options
 */
export function autopilotPanel(run, { running, stopping, onShow, fileUrl, conceptsUrl, error }) {
  if (!run) {
    return h('section.card.ap.ap-idle', { attrs: { 'aria-label': 'Autopilot' } },
      h('h3.ap-h', 'Autopilot'),
      h('p.ap-note', 'Press Start autopilot. The agent researches competitors, reviews and forum posts, answers its own questions, and draws 1–3 distinct concepts, each the whole app.'));
  }
  // A run.json left running by a closed server ended there.
  const state = running ? (stopping ? 'stopping' : 'running') : run.state === 'running' ? 'stopped' : run.state;
  const active = new Set(run.now.map((n) => n.worker));
  const finished = run.steps.filter((s) => !(s.state === 'running' && active.has(s.worker)));
  return h('section.card.ap', { data: { s: state }, attrs: { 'aria-label': 'Autopilot', 'aria-live': 'polite' } },
    h('div.ap-top',
      h('h3.ap-h', running ? spinner() : null, HEADS[state]?.(run) ?? 'Autopilot'),
      running ? h('button.btn.sm.ap-show', { type: 'button', attrs: { 'aria-haspopup': 'dialog' }, onclick: onShow }, 'Show in Agent activity') : null),
    finished.length ? h('ul.ap-done', finished.map((s) => h('li', { data: { s: s.state } }, s.state === 'done' ? icon('ok') : h('span.ap-x', '–'), s.label))) : null,
    state === 'failed' && (error || run.error) ? h('p.ap-note', error || run.error) : null,
    state === 'stopped' && run.note ? h('p.ap-note', run.note) : null, // PL-396: a run Playout found left running
    !running && (run.concepts.length || run.steps.some((s) => s.id === 'research' && s.state === 'done')) ? h('div.ap-open',
      run.concepts.length ? h('a.btn.pri.sm', { href: conceptsUrl }, 'Open concepts') : null,
      run.steps.some((s) => s.id === 'research' && s.state === 'done')
        ? h('a.lk.ap-research', { href: fileUrl('autopilot/research.md'), target: '_blank', rel: 'noopener' }, 'Read the research') : null) : null,
    run.assumptions.length ? h('div.ap-answers',
      h('h4', 'Answered for you'),
      h('ul', run.assumptions.map((a) => h('li', { title: a.why }, h('b', a.question), ' ', a.answer)))) : null);
}
