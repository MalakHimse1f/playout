import { NODE_TYPES, renderKitSpecimen } from './wire.js';

export const KIT_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
export const KIT_STATES = ['rest', 'focus', 'disabled'];
export const KIT_GROWTH = ['fixed', 'horizontal', 'vertical', 'both'];
export const KIT_CORNERS = ['house', 'square', 'rounded', 'capsule'];
export const KIT_VARIANTS = ['default', 'primary', 'secondary', 'plain', 'outline'];
export const KIT_KINDS = ['sdk', 'custom', 'design-system'];
export const KIT_NODES = [...NODE_TYPES, 'nav', 'nav-item', 'tab', 'tabs', 'panes', 'sheet', 'alert', 'action'];
export const INTERACTIVE = new Set(['button', 'action', 'field', 'row', 'toggle', 'stepper', 'picker', 'seg', 'chips', 'nav-item', 'tab']);
export const CHECKS = ['Complete', 'Sourced', 'In the house style', 'Moves', 'Measurable'];

const text = (value) => typeof value === 'string' && value.trim().length > 0;
const obj = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => obj(value) && Object.keys(value).every((key) => allowed.includes(key));
const named = (value) => typeof value === 'string' && KIT_ID.test(value);
const number = (value) => Number.isFinite(value) && value > 0 && value <= 10000;
const list = (value) => Array.isArray(value) ? value : [];
const solution = {
  halfOf: ([value]) => value / 2,
  double: ([value]) => value * 2,
  sum: ([a, b]) => a + b,
  difference: ([a, b]) => a - b,
  max: ([a, b]) => Math.max(a, b),
};

function sourceOkay(fact) {
  if (!obj(fact)) return false;
  if (fact.src === 'published') {
    return keys(fact.source, ['publisher', 'location', 'revision', 'date']) && text(fact.source.publisher) && text(fact.source.location)
      && (text(fact.source.revision) || /^\d{4}-\d\d-\d\d$/.test(fact.source.date ?? ''));
  }
  return ['estimate', 'derived'].includes(fact.src) && text(fact.source);
}

function checkFacts(facts, errors) {
  const active = new Set(), checked = new Map();
  function visit(id) {
    if (active.has(id)) { errors.push(`facts.${id}: derivation contains a cycle.`); return false; }
    if (checked.has(id)) return checked.get(id);
    const fact = Object.hasOwn(facts, id) ? facts[id] : null;
    let ok = named(id) && keys(fact, ['v', 'unit', 'src', 'source', 'calc', 'label']) && number(fact.v)
      && ['pt', 'dp', 'px', 'ms', 's', 'ratio', 'items', '%'].includes(fact.unit) && sourceOkay(fact);
    if (ok && fact.src === 'derived') {
      active.add(id);
      const [op, ...refs] = list(fact.calc);
      const unary = ['halfOf', 'double'].includes(op);
      ok = Object.hasOwn(solution, op) && refs.length === (unary ? 1 : 2)
        && refs.every((ref) => named(ref) && visit(ref) && facts[ref].unit === fact.unit)
        && Math.abs(solution[op](refs.map((ref) => facts[ref].v)) - fact.v) < 1e-6;
      active.delete(id);
    } else if (ok && fact.calc !== undefined) ok = false;
    if (!ok) errors.push(`facts.${id}: give a positive quantity, unit, supporting evidence and a matching derivation where applicable.`);
    checked.set(id, ok);
    return ok;
  }
  for (const id of Object.keys(facts)) visit(id);
}

export function kitCheckProblems(kit, targets = []) {
  const [complete, sourced, style, moves, measured] = CHECKS.map(() => []);
  const facts = obj(kit?.facts) ? kit.facts : {};
  const catalog = list(kit?.catalog);
  const units = { ios: 'pt', android: 'dp', web: 'px', mac: 'pt', windows: 'px', desktop: 'px' };
  const unit = Object.hasOwn(units, kit?.platform) ? units[kit.platform] : undefined;
  const fact = (id, unit) => named(id) && Object.hasOwn(facts, id) && number(facts[id]?.v) && (!unit || facts[id].unit === unit);
  const seen = new Set();
  if (!keys(kit, ['v', 'id', 'name', 'platform', 'min_os', 'facts', 'minimum', 'catalog', 'sources', 'summary', 'missing'])
    || kit.v !== 1 || !named(kit.id) || !text(kit.name) || !unit || !text(kit.min_os) || !catalog.length || catalog.length > KIT_NODES.length) {
    complete.push('Kit: give a version, revision ID, name, platform, minimum OS and a supported catalog.');
  }
  for (const field of ['sources', 'missing']) {
    if (kit?.[field] !== undefined && (!Array.isArray(kit[field]) || !kit[field].every(text))) complete.push(`${field}: supply a list of nonempty strings.`);
  }
  if (!keys(kit?.minimum, ['tap', 'text']) || !fact(kit.minimum.tap, unit) || !fact(kit.minimum.text, unit)) {
    complete.push('minimum: reference positive tap and text size facts in the platform unit.');
  }
  if (!Object.keys(facts).length || Object.keys(facts).length > 150) sourced.push('facts: supply between 1 and 150 measurements.');
  else checkFacts(facts, sourced);

  const prose = (value, where) => {
    if (value === undefined) return;
    if (typeof value !== 'string') { sourced.push(`${where}: use text with {fact-id} for quantities.`); return; }
    const plain = value.replace(/\{([a-z0-9-]+)\}/g, (_, id) => {
      if (!fact(id)) sourced.push(`${where}: ${id} is not a fact.`);
      return '';
    });
    if (/\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|half|quarter)\b/i.test(plain)) sourced.push(`${where}: reference quantitative claims as {fact-id}.`);
  };
  const testDrawing = (drawing, where, depth = 0) => {
    if (!obj(drawing) || !KIT_NODES.includes(drawing.node) || depth > 2) { complete.push(`${where}: select a drawable primitive.`); return false; }
    if (!keys(drawing, ['node', 'corner', 'variant', 'label', 'states', 'wrap', 'children'])
      || (drawing.corner !== undefined && !KIT_CORNERS.includes(drawing.corner))
      || (drawing.variant !== undefined && !KIT_VARIANTS.includes(drawing.variant))
      || (drawing.wrap !== undefined && typeof drawing.wrap !== 'boolean')) style.push(`${where}: use the shared corners, variants and wrapping options.`);
    if (drawing.label !== undefined && (!text(drawing.label) || drawing.label.length > 160)) complete.push(`${where}.label: give a readable specimen label.`);
    if (drawing.children !== undefined && (!['custom', 'v', 'h', 'card'].includes(drawing.node) || !Array.isArray(drawing.children) || !drawing.children.length || drawing.children.length > 4)) {
      complete.push(`${where}.children: compose up to four primitives in a custom view, stack or card.`);
      return false;
    }
    return list(drawing.children).map((child, i) => testDrawing(child, `${where}.children[${i}]`, depth + 1)).every(Boolean);
  };

  for (const part of catalog) {
    const node = part?.node ?? 'Unnamed part';
    if (!keys(part, ['node', 'name', 'built_with', 'kind', 'limits', 'size', 'drawing', 'motion']) || seen.has(node)
      || !KIT_NODES.includes(node) || !text(part.name) || !text(part.built_with) || !KIT_KINDS.includes(part.kind)) complete.push(`${node}: give a unique supported node, name, API and binding kind.`);
    seen.add(node);
    if (!keys(part?.size, ['w', 'h', 'grow', 'text']) || !fact(part.size.w, unit) || !fact(part.size.h, unit) || !KIT_GROWTH.includes(part.size.grow)
      || (part.size.text !== undefined && !fact(part.size.text, unit))) complete.push(`${node}.size: give minimum width, height and a growth rule using platform facts.`);
    const states = list(part?.drawing?.states);
    if (!states.includes('rest') || new Set(states).size !== states.length || states.some((state) => !KIT_STATES.includes(state))) {
      complete.push(`${node}.drawing.states: include rest and use each supported state once.`);
    }
    if (testDrawing(part?.drawing, `${node}.drawing`) && states.some((state) => !renderKitSpecimen(kit, part, { state }))) complete.push(`${node}.drawing: a declared state could not be rendered.`);
    if (part?.motion !== 'static') {
      const motion = part?.motion;
      if (!keys(motion, ['type', 'from', 'to', 'duration']) || motion.type !== 'linear-width' || !fact(motion.from, unit) || !fact(motion.to, unit) || !fact(motion.duration, 'ms')) {
        moves.push(`${node}.motion: declare static or a continuous linear-width transition with endpoints and duration.`);
      }
    }
    prose(part?.limits, `${node}.limits`);
    if (/\b\d+(?:\.\d+)?\s*(?:pt|px|dp|ms|seconds?|%)\b|\b(?:width|height|spacing|padding|duration)\s*:\s*\d/i.test(part?.built_with ?? '')) {
      sourced.push(`${node}.built_with: cite numeric requirements through facts in limits or size.`);
    }
  }
  prose(kit?.summary, 'summary');
  for (const item of list(kit?.missing)) prose(item, 'missing');
  for (const region of targets) {
    if (!number(region.w) || !number(region.h) || !region.cls?.h || !obj(region.safe) || !Array.isArray(region.reserved)) {
      complete.push(`${region.target}/${region.state}: the device kit lacks size, class, safe areas or reserved regions.`);
    }
  }
  return [complete, sourced, style, moves, measured];
}

export function kitFactCounts(kit) {
  const facts = Object.values(kit?.facts ?? {});
  return Object.fromEntries(['published', 'derived', 'estimate'].map((src) => [src, facts.filter((fact) => fact?.src === src).length]));
}

export function kitLimits(kit, part) {
  return typeof part?.limits === 'string' ? part.limits.replace(/\{([a-z0-9-]+)\}/g, (match, id) => {
    const fact = kit?.facts?.[id];
    if (!fact) return match;
    // a count sits in a sentence that already names what is counted
    return fact.unit === 'items' ? String(fact.v) : `${fact.v} ${fact.unit}`;
  }) : '';
}

export function kitLabel(kit) {
  if (!kit?.id || kit.status === 'built-in') return '';
  return [kit.id, kit.status === 'unreviewed' ? 'Unreviewed' : kit.status === 'legacy' ? 'Legacy kit' : null, kit.draft ? 'Draft kit' : null].filter(Boolean).join(' · ');
}
