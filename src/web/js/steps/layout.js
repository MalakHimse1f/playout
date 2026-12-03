// Stand-in until the Layout step is built: replace this whole file with the step module.
import { placeholder } from './placeholder.js';

const running = (state, stages) => state?.job?.state === 'running' && stages.includes(state.job.stage);

export default placeholder({
  id: 'layout',
  label: 'Layout',
  lead: "Every screen of the slice on every device and state the project ships to, with the parts and what each is built with.",
  items: ["Each target in each of its states","The parts of a screen and the Then each comes from","What each part is built with, and how that is known"],
  status: (view, state) => (running(state, ['layout']) ? 'running' : 'empty'),
});
