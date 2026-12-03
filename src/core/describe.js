// Prints a shape (src/core/shapes.js) as compact, TypeScript-like text for a stage prompt.

import { DEFS, STAGES } from './shapes.js';

const WIDTH = 100;
const LEGEND = '// A key ending in ? is optional. No other keys. id: lower-case letters, digits and hyphens.';

const pad = (depth) => '  '.repeat(depth);

function block(entries, depth) {
  const inline = `{ ${entries.map(([k, v]) => `${k}: ${print(v, depth + 1)}`).join(', ')} }`;
  if (!inline.includes('\n') && inline.length + 2 * depth <= WIDTH) return inline;
  return `{\n${entries.map(([k, v]) => `${pad(depth + 1)}${k}: ${print(v, depth + 1)}`).join('\n')}\n${pad(depth)}}`;
}

function print(shape, depth) {
  if (typeof shape === 'string') return shape;
  if (!Array.isArray(shape)) return block(Object.entries(shape), depth);
  const [head, ...rest] = shape;
  if (head === 'ref') return rest[0];
  if (head === 'enum') return rest.map((v) => JSON.stringify(v)).join(' | ');
  if (head === 'union') {
    const [tag, variants] = rest;
    return Object.entries(variants)
      .map(([name, fields]) => `\n${pad(depth + 1)}| ${block([[tag, ['enum', name]], ...Object.entries(fields)], depth + 2)}`)
      .join('');
  }
  const item = print(head, depth);
  return Array.isArray(head) && (head[0] === 'enum' || head[0] === 'union') ? `(${item})[]` : `${item}[]`;
}

/** The names a shape refers to, in the order first met, following references. */
function refsIn(shape, found = []) {
  if (!shape || typeof shape !== 'object') return found;
  if (Array.isArray(shape) && shape[0] === 'ref') {
    if (!found.includes(shape[1])) {
      found.push(shape[1]);
      refsIn(DEFS[shape[1]], found);
    }
  } else Object.values(shape).forEach((inner) => refsIn(inner, found));
  return found;
}

const named = (name, shape) => `type ${name} = ${print(shape, 0)}`;

/** The shape, followed by each named shape it refers to, once. */
export function describe(shape) {
  return [LEGEND, print(shape, 0).trimStart(), ...refsIn(shape).map((name) => named(name, DEFS[name]))].join('\n\n');
}

/** A stage's output shape, ready for its prompt. */
export function describeStage(name) {
  const shape = STAGES[name];
  if (!shape) throw new Error(`There is no stage "${name}".`);
  return describe(shape);
}
