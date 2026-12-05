// Make a backlog (PL-187), on the concepts canvas: one agent run proposes backlog items from the concept shown
// (src/server/concept-backlog.js), a sheet lists them with checkboxes, and only Write backlog writes the ones checked
// into the project's BACKLOG.md and work/ folders. Cancel writes nothing. The written items are on the project page's
// Backlog list, which the toast opens.
import { navigate } from '../app.js';
import { request } from '../api.js';
import { dialog, h, plural, toast } from '../ui.js';

const enc = encodeURIComponent;
const POLL_MS = 1500;
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** The "Make a backlog" button; `concept()` is the concept on screen when it is pressed. */
export function backlogButton({ projectId, featureId, concept }) {
  const base = `/api/projects/${enc(projectId)}/features/${enc(featureId)}/concepts`;
  const button = h('button.btn.sm.cx-make', { type: 'button', onclick: () => make() }, 'Make a backlog');

  async function make() {
    const c = concept();
    if (!c || button.disabled) return;
    button.disabled = true;
    button.setAttribute('aria-busy', 'true');
    button.textContent = `Slicing ${c.name}…`;
    let job;
    try {
      job = (await request('POST', `${base}/${c.n}/backlog`, {})).job;
      while (job.state === 'running') {
        await wait(POLL_MS);
        job = await request('GET', `/api/jobs/${enc(job.id)}`);
      }
    } catch (error) {
      toast(error.message, { ms: 8000 });
      return;
    } finally {
      button.disabled = false;
      button.removeAttribute('aria-busy');
      button.textContent = 'Make a backlog';
    }
    if (job.state !== 'done') return toast(job.error || 'No backlog was proposed.', { ms: 8000 });
    preview(c, job);
  }

  async function preview(c, job) {
    const { items } = job.result;
    const titles = new Map(c.screens.map((s) => [s.id, s.title]));
    const boxes = items.map(() => h('input', { type: 'checkbox', checked: true }));
    const written = await dialog({
      title: `Make a backlog from ${c.name}`,
      sub: 'One item per buildable slice. Nothing is written until you press Write backlog.',
      cls: 'cx-bl',
      body: h('ul.cx-bl-list', items.map((item, i) => h('li', h('label',
        boxes[i],
        h('span.cx-bl-t', h('b', item.title),
          h('small', h('span.tag', 'Enhancement'), ' ', plural(item.screens.length, 'screen'), ': ', item.screens.map((id) => titles.get(id) ?? id).join(', '),
            ' · ', plural(item.scenarios.length, 'scenario'))))))),
      actions: [
        { label: 'Cancel' },
        {
          label: 'Write backlog', primary: true,
          on: async () => {
            const picked = boxes.flatMap((b, i) => (b.checked ? [i] : []));
            if (!picked.length) throw new Error('Check at least one item to write.');
            return request('POST', `${base}/${c.n}/backlog/write`, { job: job.id, picked });
          },
        },
      ],
    });
    if (!written) return;
    toast(`Wrote ${plural(written.items.length, 'item')} to BACKLOG.md: ${written.items.map((x) => x.id).join(', ')}. Not committed.`,
      { action: { label: 'Open the backlog', on: () => navigate(`/p/${enc(projectId)}`) }, ms: 10000 });
  }

  return button;
}
