// Stand-in until the Decide step is built: replace this whole file with the step module.
import { placeholder } from './placeholder.js';

const running = (state, stages) => state?.job?.state === 'running' && stages.includes(state.job.stage);

export default placeholder({
  id: 'decide',
  label: 'Decide',
  lead: "The facts come first: who it is for, what should change, what data it can use and where it ships. Then each decision plays out as its Given, its When and every Then, drawn as a lo-fi wireframe with what it costs.",
  items: ["Facts to confirm, each with what the research found and how it is known","Decisions with two or three priced options and a wireframe for each","What a choice rules out, adds or changes further down"],
  status: (view, state) => (running(state, ['facts', 'decisions']) ? 'running' : view?.has.facts ? 'ready' : 'empty'),
});
