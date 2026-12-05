// Concept autopilot on the Brief canvas (PL-181): a quiet live list of what the agent is doing now, what it answered for
// the person, and, once it ends, the way into the concepts canvas (PL-182).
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
 * @param {{ running: boolean, stopping?: boolean, onStop: Function, fileUrl: (path: string) => string, conceptsUrl: string, error?: string }} options
 */
export function autopilotPanel(run, { running, stopping, onStop, fileUrl, conceptsUrl, error }) {
  if (!run) {
    return h('section.card.ap.ap-idle', { attrs: { 'aria-label': 'Autopilot' } },
      h('h3.ap-h', 'Autopilot'),
      h('p.ap-note', 'Press Start autopilot. The agent researches competitors, reviews and forum posts, answers its own questions, and draws 1–3 distinct concepts, each the whole app.'));
  }
  // A run.json left running by a closed server ended there. Stop is shown at once (PL-208), before the server answers.
  const state = running ? (stopping ? 'stopping' : 'running') : run.state === 'running' ? 'stopped' : run.state;
  const active = new Set(run.now.map((n) => n.worker));
  const finished = run.steps.filter((s) => !(s.state === 'running' && active.has(s.worker)));
  return h('section.card.ap', { data: { s: state }, attrs: { 'aria-label': 'Autopilot', 'aria-live': 'polite' } },
    h('div.ap-top',
      h('h3.ap-h', HEADS[state]?.(run) ?? 'Autopilot'),
      running ? h('button.btn.sm', { type: 'button', disabled: stopping, onclick: onStop }, stopping ? 'Stopping' : 'Stop') : null),
    finished.length ? h('ul.ap-done', finished.map((s) => h('li', { data: { s: s.state } }, s.state === 'done' ? icon('ok') : h('span.ap-x', '–'), s.label))) : null,
    running && run.now.length ? h('ul.ap-now', run.now.map((n) => h('li', spinner(), h('span', stopping ? `Stopping: ${n.label}` : n.label)))) : null,
    state === 'failed' && (error || run.error) ? h('p.ap-note', error || run.error) : null,
    !running && (run.concepts.length || run.steps.some((s) => s.id === 'research' && s.state === 'done')) ? h('div.ap-open',
      run.concepts.length ? h('a.btn.pri.sm', { href: conceptsUrl }, 'Open concepts') : null,
      run.steps.some((s) => s.id === 'research' && s.state === 'done')
        ? h('a.lk.ap-research', { href: fileUrl('autopilot/research.md'), target: '_blank', rel: 'noopener' }, 'Read the research') : null) : null,
    run.assumptions.length ? h('div.ap-answers',
      h('h4', 'Answered for you'),
      h('ul', run.assumptions.map((a) => h('li', { title: a.why }, h('b', a.question), ' ', a.answer)))) : null);
}
