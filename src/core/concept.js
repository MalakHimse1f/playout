// A concept starts with one pose and can grow to the project's intended devices.
export const CONCEPT_DEPTHS = [
  { id: 'shallow', label: 'Shallow', limit: 3, focus: 'The shortest journey that demonstrates the idea. Ask up to three distinct product questions.' },
  { id: 'moderate', label: 'Moderate', limit: 6, focus: 'First use and repeat use, plus the important empty or failure states. Ask up to six distinct product questions.' },
  { id: 'deep', label: 'Deep', limit: 10, focus: 'First use, repeat use and meaningful edge cases or role changes. Ask up to ten distinct product questions.' },
];

export const conceptOf = (record) => record?.brief?.concept ?? null;

const TYPICAL = { iphone: 'portrait', duo: 'closed', ipad: 'landscape', web: 'wide', 'android-fold': 'closed' };

export function primaryPose(target) {
  return target.states.includes(TYPICAL[target.id]) ? TYPICAL[target.id] : target.states[0];
}

export function conceptStates(concept, states) {
  if (!concept || !states.length) return states;
  const primary = states.find(({ target, state }) => `${target}/${state}` === concept.primary) ?? states[0];
  return concept.expanded ? [primary, ...states.filter((s) => s !== primary)] : [primary];
}
