// Concept autopilot on the Brief canvas (PL-181): a quiet live list of what the agent is doing now, what it answered for
// the person, and, once it ends, a plain list of the concepts with links to their files. The concepts canvas (PL-182)
// replaces that list when it lands.
import { h, icon } from './ui.js';

const HEADS = {
  running: () => 'Autopilot is working',
  done: (run) => `${run.concepts.length} concept${run.concepts.length === 1 ? '' : 's'} ready`,
  stopped: () => 'Autopilot stopped',
  failed: () => 'Autopilot could not finish',
};

/**
 * @param {object|null} run the feature's autopilot run: run.json plus `concepts` (src/server/autopilot.js readAutopilot)
 * @param {{ running: boolean, stopping?: boolean, onStop: Function, fileUrl: (path: string) => string, error?: string }} options
 */
export function autopilotPanel(run, { running, stopping, onStop, fileUrl, error }) {
  if (!run) {
    return h('section.card.ap.ap-idle', { attrs: { 'aria-label': 'Autopilot' } },
      h('h3.ap-h', 'Autopilot'),
      h('p.ap-note', 'Press Start autopilot. The agent researches competitors and complaints, answers its own questions, and draws 1–3 distinct concepts in parallel.'));
  }
  const state = running ? 'running' : run.state === 'running' ? 'stopped' : run.state; // a run.json left running by a closed server ended there
  const active = new Set(run.now.map((n) => n.worker));
  const finished = run.steps.filter((s) => !(s.state === 'running' && active.has(s.worker)));
  return h('section.card.ap', { data: { s: state }, attrs: { 'aria-label': 'Autopilot', 'aria-live': 'polite' } },
    h('div.ap-top',
      h('h3.ap-h', HEADS[state]?.(run) ?? 'Autopilot'),
      running ? h('button.btn.sm', { type: 'button', disabled: stopping, onclick: onStop }, stopping ? 'Stopping' : 'Stop') : null),
    finished.length ? h('ul.ap-done', finished.map((s) => h('li', { data: { s: s.state } }, s.state === 'done' ? icon('ok') : h('span.ap-x', '–'), s.label))) : null,
    running && run.now.length ? h('ul.ap-now', run.now.map((n) => h('li', h('i.ap-spin'), h('span', n.label)))) : null,
    state === 'failed' && error ? h('p.ap-note', error) : null,
    !running && run.concepts.length ? h('ul.ap-concepts', run.concepts.map((c) => h('li',
      h('a.ap-name', { href: fileUrl(`autopilot/concepts/${c.n}/${c.screens[0]?.file ?? 'concept.json'}`), target: '_blank', rel: 'noopener' }, c.name),
      h('span.ap-pitch', c.pitch),
      h('span.ap-links',
        ...c.screens.slice(1).map((s) => h('a', { href: fileUrl(`autopilot/concepts/${c.n}/${s.file}`), target: '_blank', rel: 'noopener' }, s.title)),
        h('a', { href: fileUrl(`autopilot/${c.spec}`), target: '_blank', rel: 'noopener' }, 'Spec'))))) : null,
    !running && run.steps.some((s) => s.id === 'research' && s.state === 'done')
      ? h('a.lk.ap-research', { href: fileUrl('autopilot/research.md'), target: '_blank', rel: 'noopener' }, 'Read the research') : null,
    run.assumptions.length ? h('div.ap-answers',
      h('h4', 'Answered for you'),
      h('ul', run.assumptions.map((a) => h('li', { title: a.why }, h('b', a.question), ' ', a.answer)))) : null);
}
