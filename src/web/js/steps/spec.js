// Stand-in until the Spec step is built: replace this whole file with the step module.
import { placeholder } from './placeholder.js';

export default placeholder({
  id: 'spec',
  label: 'Spec',
  lead: "One slice written up in your team’s template and checked against your rules before anyone is asked to build it.",
  items: ["The ready check, line by line","Every scenario with its Given, When and Then","What is assumed, for engineering to confirm"],
});
