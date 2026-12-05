// The questions worth asking about each kind of thing on screen, for Ask. Plain data, so it is tested on its own.

/** Crafted questions for what is on screen: { kind } and the smallest device the slice ships to. */
export function questionsFor(about, device = 'the smallest screen') {
  switch (about.kind) {
    case 'fact': return ['How sure is this, and what changes if it is wrong?', 'What would confirm it before hand-off?', 'Which decisions depend on it?'];
    case 'decision': return ['Which option fits the facts best, and why?', 'What would people expect here?', `How does each option look on ${device}?`];
    case 'option': return [`What does this option look like on ${device}?`, 'What could go wrong with this option?', 'What would make it cheaper without losing the point?'];
    case 'given': return ['What else has to be true for this to hold?', 'Who does this leave out?', 'Which facts would change it?'];
    case 'line': return ['Why is this settled by convention?', 'When would a team decide this differently?'];
    case 'concept': return ['Which screen carries the wedge best, and which least?', 'What would a first-time user miss here?', `What changes on ${device}?`];
    default: return [`What does this look like on ${device}?`, 'What is the riskiest assumption in this feature?', 'What would it cost to add a reminder notification?'];
  }
}
