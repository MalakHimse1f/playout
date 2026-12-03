// Stand-in until the Backlog step is built: replace this whole file with the step module.
import { placeholder } from './placeholder.js';

const running = (state, stages) => state?.job?.state === 'running' && stages.includes(state.job.stage);

export default placeholder({
  id: 'backlog',
  label: 'Backlog',
  lead: "The slice as work orders, one per scenario, for a person or a coding agent. What waits for what, and what can run side by side, is worked out for you.",
  items: ["Work orders in waves","Questions that hold an order until they are settled","Build and review runs, measured"],
  status: (view, state) => (running(state, ['plan']) ? 'running' : 'empty'),
});
