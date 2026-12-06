// Make a backlog (PL-187, PL-528), on the concepts canvas: opens the feature's Backlog step, the one place every
// route's backlog items are proposed, edited and written (backlog/items.js), and starts the proposal from the concept
// shown there. There is no confirm sheet of its own: the step's item list is the one surface.
import { navigate } from '../app.js';
import { h } from '../ui.js';
import { jump } from '../layout/jump.js';

const enc = encodeURIComponent;

/** The "Make a backlog" button; `concept()` is the concept on screen when it is pressed. */
export function backlogButton({ projectId, featureId, concept }) {
  return h('button.btn.sm.cx-make', {
    type: 'button',
    onclick: () => {
      const c = concept();
      if (!c) return;
      jump({ go: () => navigate(`/p/${enc(projectId)}/f/${enc(featureId)}/backlog`) }, 'backlog', { concept: c.n });
    },
  }, 'Make a backlog');
}
