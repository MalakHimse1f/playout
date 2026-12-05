// The step modules, by id. The frame shows the steps the project's playbook lists, in its order.
// Each step is one file, steps/<id>.js, exporting a module of the form in frame.js.

import brief from './brief.js';
import research from './research.js';
import decide from './decide.js';
import scope from './scope.js';
import layout from './layout.js';
import visual from './visual.js';
import spec from './spec.js';
import backlog from './backlog.js';
import { placeholder } from './placeholder.js';

const MODULES = { brief, research, decide, scope, visual, layout, spec, backlog };

const capital = (id) => id.charAt(0).toUpperCase() + id.slice(1).replace(/-/g, ' ');

/** The module for a step id. A step the project names but nobody has built gets a placeholder. */
export function stepModule(id) {
  return MODULES[id] ??= placeholder({ id, label: capital(id), lead: 'This step is in your team’s playbook, and Playout has nothing to show for it yet.' });
}
