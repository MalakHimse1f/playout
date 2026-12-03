// The step modules, by id. The frame shows the steps the project's playbook lists, in its order.
// To build a step: write steps/<id>.js exporting a module of the form in frame.js, import it here,
// and replace its placeholder() entry.

import brief from './brief.js';
import research from './research.js';
import { placeholder } from './placeholder.js';

const running = (state, stages) => state?.job?.state === 'running' && stages.includes(state.job.stage);

const MODULES = {
  brief,
  research,
  decide: placeholder({
    id: 'decide',
    label: 'Decide',
    lead: 'The facts come first: who it is for, what should change, what data it can use and where it ships. Then each decision plays out as its Given, its When and every Then, drawn as a lo-fi wireframe with what it costs.',
    items: ['Facts to confirm, each with what the research found and how it is known', 'Decisions with two or three priced options and a wireframe for each', 'What a choice rules out, adds or changes further down'],
    status: (view, state) => (running(state, ['facts', 'decisions']) ? 'running' : view?.has.facts ? 'ready' : 'empty'),
  }),
  scope: placeholder({
    id: 'scope',
    label: 'Scope',
    lead: 'Your choices add up against the allowance. Over it, a thin version ships first and the rest waits in slice 2, already decided.',
    items: ['Slice 1 and slice 2 side by side', 'The smallest cut that fits, proposed, never forced', 'Sign-offs and exceptions, with who gave them'],
  }),
  layout: placeholder({
    id: 'layout',
    label: 'Layout',
    lead: 'Every screen of the slice on every device and state the project ships to, with the parts and what each is built with.',
    items: ['Each target in each of its states', 'The parts of a screen and the Then each comes from', 'What each part is built with, and how that is known'],
    status: (view, state) => (running(state, ['layout']) ? 'running' : 'empty'),
  }),
  spec: placeholder({
    id: 'spec',
    label: 'Spec',
    lead: 'One slice written up in your team’s template and checked against your rules before anyone is asked to build it.',
    items: ['The ready check, line by line', 'Every scenario with its Given, When and Then', 'What is assumed, for engineering to confirm'],
  }),
  backlog: placeholder({
    id: 'backlog',
    label: 'Backlog',
    lead: 'The slice as work orders, one per scenario, for a person or a coding agent. What waits for what, and what can run side by side, is worked out for you.',
    items: ['Work orders in waves', 'Questions that hold an order until they are settled', 'Build and review runs, measured'],
    status: (view, state) => (running(state, ['plan']) ? 'running' : 'empty'),
  }),
};

const capital = (id) => id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ');

/** The module for a step id. A step the project names but nobody has built gets a placeholder. */
export function stepModule(id) {
  return MODULES[id] ??= placeholder({ id, label: capital(id), lead: 'This step is in your team’s playbook, and Playout has nothing to show for it yet.' });
}
