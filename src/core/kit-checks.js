import { NODE_TYPES, renderKitSpecimen } from './wire.js';
import { validatePlaybook } from './playbook-policy.js';

export const KIT_ID = /^[a-z0-9][a-z0-9-]{0,79}$/;
export const KIT_KIND_LIST = ['components', 'devices', 'surfaces', 'presets'];
export const KIT_STATES = ['rest', 'focus', 'disabled'];
export const KIT_GROWTH = ['fixed', 'horizontal', 'vertical', 'both'];
export const KIT_CORNERS = ['house', 'square', 'rounded', 'capsule'];
export const KIT_VARIANTS = ['default', 'primary', 'secondary', 'plain', 'outline'];
export const KIT_KINDS = ['sdk', 'custom', 'design-system'];
export const KIT_NODES = [...NODE_TYPES, 'nav', 'nav-item', 'tab', 'tabs', 'panes', 'sheet', 'alert', 'action'];
export const INTERACTIVE = new Set(['button', 'action', 'field', 'row', 'toggle', 'stepper', 'picker', 'seg', 'chips', 'nav-item', 'tab']);
export const CHECKS = ['Complete', 'Sourced', 'In the house style', 'Moves', 'Measurable'];
export const CHECKS_BY_KIND = {
  components: CHECKS,
  devices: CHECKS,
  surfaces: CHECKS,
  presets: ['Complete', 'Sourced', 'Guarantees and checkability', 'Moves', 'Real-slice comparison'],
};

const DEVICE_PLATFORMS = ['ios', 'ipados', 'android', 'web', 'mac', 'windows', 'watchos', 'visionos', 'other'];
const DEVICE_GROUPS = ['phone', 'foldable', 'tablet', 'web', 'desktop', 'watch', 'spatial'];
const DEVICE_KINDS = ['slab', 'fold', 'win'];
const DEVICE_ROLES = ['main', 'top', 'bottom', 'left', 'right', 'cover', 'strip'];
const DEVICE_LAYERS = ['screen', 'win', 'span', 'a', 'b', 'out'];
const SIZE_CLASSES_H = ['compact', 'regular', 'small', 'medium', 'expanded', 'large', 'extra-large'];
const SIZE_CLASSES_V = ['', 'compact', 'regular', 'medium', 'expanded'];
const SURFACE_PLATFORMS = ['ios', 'ipados', 'android', 'web', 'mac', 'windows', 'watchos', 'visionos'];
const SURFACE_FAMILIES = ['widget', 'accessory', 'live-activity', 'complication', 'tile', 'card'];
const SURFACE_STATES = ['default', 'empty', 'stale', 'redacted', 'loading', 'error'];
const SURFACE_ACTIONS = ['open-app', 'app-intent', 'deep-link', 'toggle', 'none'];
const SURFACE_UPDATE_CAUSES = ['timeline', 'push', 'activity-kit', 'event', 'manual'];
const PRESET_STEPS = ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'];
const PRESET_PROTECTED_STEPS = ['research', 'decide'];
const PRESET_STATES = ['empty', 'loading', 'error', 'offline'];
const PRESET_TEMPLATES = ['gwt', 'ears', 'story', 'checklist'];
const PRESET_SIZES = ['fix', 'improvement', 'feature'];
const PRESET_READERS = ['product', 'engineering', 'design', 'qa', 'lead'];
const PRESET_BACKING_WHEN = ['screen', 'always', 'data-model', 'privacy', 'new-infrastructure'];
const PRESET_SKIP_WHEN = ['screenless', 'single-scenario'];
const PRESET_OUTPUT_FORMATS = ['open-md', 'tracker-json', 'tracker-md'];
const PRESET_TRACKERS = ['GitHub', 'Linear', 'Jira', 'Generic'];
const PRESET_OUTPUT_FIELDS = ['title', 'scenarioMarkdown', 'size', 'id', 'links', 'slice', 'flags'];
const PRESET_HARNESSES = ['work-order-md', 'brief-md', 'backlog-json'];
/** The smallest thing a person can reliably tap or click, per platform unit: iOS 44 pt, Material 48 dp, WCAG 24 px. */
export const PLATFORM_TAP = { pt: 44, dp: 48, px: 24 };
const PLATFORM_TAP_FLOOR = { pt: 24, dp: 44, px: 24 };
const PLATFORM_TEXT_FLOOR = { pt: 11, dp: 11, px: 11 };
const UNSAFE_HTML = /<\s*(?:script|iframe|object|embed|style|svg|img|link|meta)\b|javascript:|on[a-z]+\s*=/i;
const COLOR_STYLE = /\b(?:color|background|fill|stroke)\s*:\s*#?[a-z0-9]/i;

const text = (value) => typeof value === 'string' && value.trim().length > 0;
const obj = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);
const keys = (value, allowed) => obj(value) && Object.keys(value).every((key) => allowed.includes(key));
const named = (value) => typeof value === 'string' && KIT_ID.test(value);
const number = (value) => Number.isFinite(value) && value > 0 && value <= 10000;
const nonNeg = (value, max = 20000) => Number.isFinite(value) && value >= 0 && value <= max;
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

function checkFacts(facts, errors, {
  units = ['pt', 'dp', 'px', 'ms', 's', 'ratio', 'items', '%'],
  allowZero = false,
  maxValue = 10000,
} = {}) {
  const active = new Set(), checked = new Map();
  const validNum = (v) => Number.isFinite(v) && (allowZero ? v >= 0 : v > 0) && v <= maxValue;
  function visit(id) {
    if (active.has(id)) { errors.push(`facts.${id}: derivation contains a cycle.`); return false; }
    if (checked.has(id)) return checked.get(id);
    const fact = Object.hasOwn(facts, id) ? facts[id] : null;
    let ok = named(id) && keys(fact, ['v', 'unit', 'src', 'source', 'calc', 'label']) && validNum(fact.v)
      && units.includes(fact.unit) && sourceOkay(fact);
    if (ok && fact.src === 'derived') {
      active.add(id);
      const [op, ...refs] = list(fact.calc);
      const unary = ['halfOf', 'double'].includes(op);
      ok = Object.hasOwn(solution, op) && refs.length === (unary ? 1 : 2)
        && refs.every((ref) => named(ref) && visit(ref) && facts[ref].unit === fact.unit)
        && Math.abs(solution[op](refs.map((ref) => facts[ref].v)) - fact.v) < 1e-6;
      active.delete(id);
    } else if (ok && fact.calc !== undefined) ok = false;
    if (!ok) errors.push(`facts.${id}: give a ${allowZero ? 'non-negative' : 'positive'} quantity, unit, supporting evidence and a matching derivation where applicable.`);
    checked.set(id, ok);
    return ok;
  }
  for (const id of Object.keys(facts)) visit(id);
}

function checkProseNumbers(facts, value, where, sourced, allowZero = false) {
  if (value === undefined) return;
  if (typeof value !== 'string') { sourced.push(`${where}: use text with {fact-id} for quantities.`); return; }
  const plain = value.replace(/\{([a-z0-9-]+)\}/g, (_, id) => {
    const f = Object.hasOwn(facts, id) ? facts[id] : null;
    if (!named(id) || !f || !Number.isFinite(f.v) || (!allowZero && f.v <= 0)) sourced.push(`${where}: ${id} is not a fact.`);
    return '';
  });
  if (/\d|\b(?:one|two|three|four|five|six|seven|eight|nine|ten|half|quarter)\b/i.test(plain)) {
    sourced.push(`${where}: reference quantitative claims as {fact-id}.`);
  }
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

export function kitDraftStatus(kit) {
  const counts = kitFactCounts(kit);
  return { counts, draft: counts.estimate > counts.published + counts.derived };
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

function hasUnsafeText(value) {
  if (typeof value === 'string') return UNSAFE_HTML.test(value) || COLOR_STYLE.test(value);
  if (Array.isArray(value)) return value.some(hasUnsafeText);
  if (obj(value)) return Object.values(value).some(hasUnsafeText);
  return false;
}

/** Mechanical checks for a declarative device kit revision. Returns [complete, sourced, style, moves, measured]. */
export function deviceKitCheckProblems(kit) {
  const [complete, sourced, style, moves, measured] = CHECKS.map(() => []);
  const facts = obj(kit?.facts) ? kit.facts : {};
  const unit = ['pt', 'dp', 'px'].includes(kit?.unit) ? kit.unit : null;
  const factRef = (id, allowedUnits = null, allowZero = false) => {
    if (!named(id) || !Object.hasOwn(facts, id)) return false;
    const f = facts[id];
    if (!Number.isFinite(f?.v) || (allowZero ? f.v < 0 : f.v <= 0)) return false;
    if (allowedUnits && !allowedUnits.includes(f.unit)) return false;
    return true;
  };
  const allowedTop = ['v', 'id', 'target', 'name', 'platform', 'group', 'vendor', 'kind', 'unit', 'min_os', 'sources', 'summary', 'minimum', 'frame', 'sharedParts', 'states', 'motion', 'staticReason', 'facts'];
  if (!keys(kit, allowedTop) || kit.v !== 1 || !named(kit.id) || !named(kit.target) || !text(kit.name)
    || !DEVICE_PLATFORMS.includes(kit.platform) || !DEVICE_GROUPS.includes(kit.group) || !DEVICE_KINDS.includes(kit.kind)
    || !unit || !text(kit.min_os)) {
    complete.push('Device kit: supply version 1, revision ID, logical target, name, platform, group, frame kind, unit and minimum OS.');
  }
  if (kit?.sources !== undefined && (!Array.isArray(kit.sources) || !kit.sources.every(text))) {
    complete.push('sources: supply a list of nonempty strings.');
  }
  if (!keys(kit?.minimum, ['tap', 'text']) || !factRef(kit.minimum.tap, [unit]) || !factRef(kit.minimum.text, [unit])) {
    complete.push('minimum: reference positive tap and text size facts in the device unit.');
  }
  if (!Object.keys(facts).length || Object.keys(facts).length > 200) {
    sourced.push('facts: supply between 1 and 200 sourced measurements.');
  } else {
    checkFacts(facts, sourced, {
      units: ['pt', 'dp', 'px', 'mm', 'deg', 'ppi', 'ms', 's', 'ratio', 'items', '%'],
      allowZero: true,
      maxValue: 20000,
    });
  }
  if (!obj(kit?.frame)) {
    complete.push('frame: supply declarative frame geometry.');
  } else {
    const allowedFrame = ['bodyW', 'bodyH', 'bodyR', 'thickness', 'gap', 'spine', 'displayW', 'displayH', 'displayR', 'outerW', 'outerH', 'outerR', 'foldAxis', 'foldWidth', 'windowR', 'windowStyle', 'titleBarH', 'menuBarH'];
    if (!keys(kit.frame, allowedFrame)) complete.push('frame: contains unsupported geometry fields.');
    if (kit.kind === 'slab') {
      if (!factRef(kit.frame.displayW, [unit]) || !factRef(kit.frame.displayH, [unit])) {
        complete.push('frame: slab devices require displayW and displayH facts in the device unit.');
      }
    } else if (kit.kind === 'fold') {
      for (const k of ['bodyW', 'bodyH', 'thickness', 'displayW', 'displayH', 'outerW', 'outerH']) {
        if (!factRef(kit.frame[k], ['mm', unit])) complete.push(`frame.${k}: foldable devices require a sourced dimension fact.`);
      }
      if (kit.frame.foldWidth !== undefined && !factRef(kit.frame.foldWidth, [unit], true)) {
        complete.push('frame.foldWidth: reference a non-negative fact in the device unit.');
      }
    } else if (kit.kind === 'win') {
      if (kit.frame.windowR !== undefined && !factRef(kit.frame.windowR, [unit], true)) {
        complete.push('frame.windowR: reference a non-negative corner radius fact.');
      }
    }
  }

  const states = list(kit?.states);
  if (!states.length || states.length > 20) complete.push('states: supply between 1 and 20 device poses or states.');
  const seenStates = new Set();
  const stateMap = new Map();
  for (const st of states) {
    const sid = st?.id ?? 'unnamed-state';
    if (!keys(st, ['id', 'label', 'alias', 'orient', 'pose', 'display', 'rot', 'sharedParts', 'rig', 'window', 'regions', 'rules'])
      || !named(st.id) || seenStates.has(st.id) || !text(st.label) || !['portrait', 'landscape'].includes(st.orient) || !text(st.pose)) {
      complete.push(`states.${sid}: supply unique slug ID, label, orientation and pose.`);
    }
    seenStates.add(sid);
    stateMap.set(sid, st);
    if (st?.rig !== undefined) {
      if (!keys(st.rig, ['hinge', 'elev', 'yaw', 'tx', 'rz', 'fy', 'focus', 'persp'])
        || (st.rig.hinge !== undefined && (!Number.isFinite(st.rig.hinge) || st.rig.hinge < 0 || st.rig.hinge > 180))) {
        complete.push(`states.${sid}.rig: supply valid 3D pose numbers with hinge between 0 and 180 degrees.`);
      }
    }
    const regions = list(st?.regions);
    if (!regions.length) complete.push(`states.${sid}.regions: supply at least one region.`);
    const seenReg = new Set();
    for (const r of regions) {
      const rid = r?.id ?? 'unnamed-region';
      if (!keys(r, ['id', 'role', 'layer', 'display', 'x', 'y', 'w', 'h', 'safe', 'reserved', 'cls', 'note'])
        || !named(r.id) || seenReg.has(r.id) || !DEVICE_ROLES.includes(r.role)
        || (r.layer !== undefined && !DEVICE_LAYERS.includes(r.layer))
        || !nonNeg(r.x) || !nonNeg(r.y) || !number(r.w) || !number(r.h)) {
        complete.push(`states.${sid}.regions.${rid}: supply unique ID, role and positive dimensions.`);
        continue;
      }
      seenReg.add(rid);
      if (!keys(r.safe, ['t', 'r', 'b', 'l']) || !['t', 'r', 'b', 'l'].every((k) => nonNeg(r.safe[k]))) {
        complete.push(`states.${sid}.regions.${rid}.safe: supply non-negative t, r, b, l insets.`);
      } else {
        const usableW = r.w - r.safe.l - r.safe.r;
        const usableH = r.h - r.safe.t - r.safe.b;
        if (usableW <= 0 || usableH <= 0) {
          measured.push(`states.${sid}.regions.${rid}: safe area leaves no usable content rectangle (${usableW} x ${usableH} ${unit ?? ''}).`);
        }
      }
      if (!keys(r.cls, ['h', 'v']) || !SIZE_CLASSES_H.includes(r.cls.h) || !SIZE_CLASSES_V.includes(r.cls.v)) {
        complete.push(`states.${sid}.regions.${rid}.cls: supply valid horizontal and vertical size classes.`);
      }
      if (!Array.isArray(r.reserved)) {
        complete.push(`states.${sid}.regions.${rid}.reserved: supply a list of reserved rectangles (empty if none).`);
      } else {
        for (const q of r.reserved) {
          if (!keys(q, ['id', 'x', 'y', 'w', 'h', 'note']) || !text(q.id) || !nonNeg(q.x) || !nonNeg(q.y) || !number(q.w) || !number(q.h)) {
            complete.push(`states.${sid}.regions.${rid}.reserved: supply valid rectangle coordinates and size.`);
          } else if (q.x + q.w > r.w + 1 || q.y + q.h > r.h + 1) {
            measured.push(`states.${sid}.regions.${rid}.reserved.${q.id}: reserved rectangle exceeds region bounds (${r.w} x ${r.h}).`);
          }
        }
      }
    }
  }

  if (hasUnsafeText(kit)) {
    style.push('Device kit: keep copy plain monochrome text with no inline color styles or HTML/script markup.');
  }

  if (kit?.motion === 'static') {
    if (!text(kit.staticReason)) moves.push('staticReason: explain why this device kit has no pose transition.');
  } else if (obj(kit?.motion)) {
    const m = kit.motion;
    if (!keys(m, ['type', 'states', 'duration', 'reducedMotion'])
      || !['pose-transition', 'fold-transition', 'resize-transition'].includes(m.type)
      || !Array.isArray(m.states) || m.states.length < 2
      || !factRef(m.duration, ['ms'])) {
      moves.push('motion: declare static (with staticReason) or a pose/fold/resize transition with at least two states and a duration fact in ms.');
    } else {
      for (const sid of m.states) {
        if (!stateMap.has(sid)) moves.push(`motion.states: "${sid}" is not a declared state.`);
      }
      const partLists = m.states.map((sid) => stateMap.get(sid)?.sharedParts ?? kit.sharedParts ?? []);
      const common = partLists.reduce((acc, cur) => acc.filter((p) => cur.includes(p)), partLists[0] ?? []);
      if (!common.length) moves.push('motion: transition states must share at least one part ID in sharedParts so transitions stay continuous.');
    }
  } else {
    moves.push('motion: declare "static" with staticReason or a valid transition object.');
  }

  if (unit && factRef(kit?.minimum?.tap, [unit]) && factRef(kit?.minimum?.text, [unit])) {
    if (facts[kit.minimum.tap].v < PLATFORM_TAP_FLOOR[unit]) {
      measured.push(`minimum.tap: ${facts[kit.minimum.tap].v} ${unit} is below the ${PLATFORM_TAP_FLOOR[unit]} ${unit} platform floor.`);
    }
    if (facts[kit.minimum.text].v < PLATFORM_TEXT_FLOOR[unit]) {
      measured.push(`minimum.text: ${facts[kit.minimum.text].v} ${unit} is below the ${PLATFORM_TEXT_FLOOR[unit]} ${unit} legibility floor.`);
    }
  }

  return [complete, sourced, style, moves, measured];
}

/** Mechanical checks for a surface kit revision (widgets, Live Activities, accessories). */
export function surfaceKitCheckProblems(kit) {
  const [complete, sourced, style, moves, measured] = CHECKS.map(() => []);
  const facts = obj(kit?.facts) ? kit.facts : {};
  const unit = ['pt', 'dp', 'px'].includes(kit?.unit) ? kit.unit : null;
  const factVal = (id, allowedUnits = null) => {
    if (!named(id) || !Object.hasOwn(facts, id)) return null;
    const f = facts[id];
    if (!number(f?.v)) return null;
    if (allowedUnits && !allowedUnits.includes(f.unit)) return null;
    return f.v;
  };
  const allowedTop = ['v', 'id', 'target', 'name', 'platform', 'min_os', 'parentHost', 'unit', 'sources', 'summary', 'minimum', 'forms', 'motion', 'staticReason', 'facts'];
  if (!keys(kit, allowedTop) || kit.v !== 1 || !named(kit.id) || !named(kit.target) || !text(kit.name)
    || !SURFACE_PLATFORMS.includes(kit.platform) || !text(kit.min_os) || !text(kit.parentHost) || !unit) {
    complete.push('Surface kit: supply version 1, revision ID, target, name, platform, minimum OS, parentHost and unit.');
  }
  if (kit?.sources !== undefined && (!Array.isArray(kit.sources) || !kit.sources.every(text))) {
    complete.push('sources: supply a list of nonempty strings.');
  }
  const minTap = factVal(kit?.minimum?.tap, [unit]);
  const minText = factVal(kit?.minimum?.text, [unit]);
  if (!keys(kit?.minimum, ['tap', 'text']) || minTap === null || minText === null) {
    complete.push('minimum: reference positive tap and text size facts in the surface unit.');
  }
  if (!Object.keys(facts).length || Object.keys(facts).length > 150) {
    sourced.push('facts: supply between 1 and 150 sourced measurements.');
  } else {
    checkFacts(facts, sourced, {
      units: ['pt', 'dp', 'px', 'ms', 's', 'min', 'items', 'ratio', '%'],
      allowZero: true,
      maxValue: 10000,
    });
  }

  const forms = list(kit?.forms);
  if (!forms.length || forms.length > 20) complete.push('forms: supply between 1 and 20 surface forms.');
  const seenForms = new Set();
  for (const form of forms) {
    const fid = form?.id ?? 'unnamed-form';
    if (!keys(form, ['id', 'name', 'family', 'size', 'resize', 'safe', 'interactiveZones', 'states', 'interaction', 'update', 'specimen'])
      || !named(form.id) || seenForms.has(form.id) || !text(form.name) || !SURFACE_FAMILIES.includes(form.family)) {
      complete.push(`forms.${fid}: supply unique slug ID, name and surface family.`);
    }
    seenForms.add(fid);
    const w = factVal(form?.size?.w, [unit]);
    const h = factVal(form?.size?.h, [unit]);
    if (!keys(form?.size, ['w', 'h', 'corner']) || w === null || h === null || (form.size.corner !== undefined && factVal(form.size.corner, [unit]) === null)) {
      complete.push(`forms.${fid}.size: reference positive width and height facts in ${unit ?? 'the surface unit'}.`);
    }
    if (form?.resize !== 'fixed') {
      const rz = form?.resize;
      const minW = factVal(rz?.minW, [unit]), maxW = factVal(rz?.maxW, [unit]);
      const minH = factVal(rz?.minH, [unit]), maxH = factVal(rz?.maxH, [unit]);
      if (!keys(rz, ['mode', 'minW', 'maxW', 'minH', 'maxH']) || rz.mode !== 'bounded'
        || minW === null || maxW === null || minH === null || maxH === null) {
        complete.push(`forms.${fid}.resize: declare "fixed" or bounded min/max width and height facts.`);
      } else if (minW > maxW || minH > maxH || (w !== null && (w < minW || w > maxW)) || (h !== null && (h < minH || h > maxH))) {
        measured.push(`forms.${fid}.resize: default dimensions must lie inside [minW..maxW] x [minH..maxH].`);
      }
    }
    if (!keys(form?.safe, ['t', 'r', 'b', 'l']) || !['t', 'r', 'b', 'l'].every((k) => nonNeg(form.safe[k]))) {
      complete.push(`forms.${fid}.safe: supply non-negative t, r, b, l insets.`);
    } else if (w !== null && h !== null && (w - form.safe.l - form.safe.r <= 0 || h - form.safe.t - form.safe.b <= 0)) {
      measured.push(`forms.${fid}.safe: safe insets leave no usable content area inside ${w} x ${h} ${unit}.`);
    }
    const states = list(form?.states);
    if (!states.includes('default') || new Set(states).size !== states.length || states.some((s) => !SURFACE_STATES.includes(s))) {
      complete.push(`forms.${fid}.states: include "default" and use each supported surface state once.`);
    }
    if (!keys(form?.interaction, ['allowed', 'forbidden', 'note']) || !Array.isArray(form.interaction.allowed)
      || !form.interaction.allowed.length || !form.interaction.allowed.every((a) => SURFACE_ACTIONS.includes(a)) || !text(form.interaction.note)) {
      complete.push(`forms.${fid}.interaction: supply allowed interactions and an interaction rule note.`);
    }
    if (!keys(form?.update, ['cause', 'cadence', 'budget', 'source'])
      || !SURFACE_UPDATE_CAUSES.includes(form.update.cause) || !text(form.update.cadence)) {
      complete.push(`forms.${fid}.update: supply update cause and cadence.`);
    }
    if (!text(form?.update?.source)) {
      sourced.push(`forms.${fid}.update.source: cite the source for this surface's update rule.`);
    }
    if (!Array.isArray(form?.interactiveZones)) {
      complete.push(`forms.${fid}.interactiveZones: supply a list of interactive zones.`);
    } else {
      for (const z of form.interactiveZones) {
        if (!keys(z, ['id', 'label', 'x', 'y', 'w', 'h', 'action']) || !named(z.id) || !text(z.label)
          || !nonNeg(z.x) || !nonNeg(z.y) || !number(z.w) || !number(z.h) || !SURFACE_ACTIONS.includes(z.action)) {
          complete.push(`forms.${fid}.interactiveZones: each zone needs id, label, bounds and action.`);
          continue;
        }
        if (w !== null && h !== null && (z.x + z.w > w + 0.5 || z.y + z.h > h + 0.5)) {
          measured.push(`forms.${fid}.interactiveZones.${z.id}: zone (${z.x + z.w} x ${z.y + z.h}) overflows form (${w} x ${h} ${unit}).`);
        }
        if (z.action !== 'none' && minTap !== null && (z.w + 0.5 < minTap || z.h + 0.5 < minTap)) {
          measured.push(`forms.${fid}.interactiveZones.${z.id}: interactive tap zone is ${z.w} x ${z.h} ${unit}; needs at least ${minTap} ${unit}.`);
        }
      }
    }
    if (form?.specimen !== undefined) {
      if (!keys(form.specimen, ['title', 'value', 'caption', 'bars', 'corner'])
        || (form.specimen.corner !== undefined && !KIT_CORNERS.includes(form.specimen.corner))) {
        style.push(`forms.${fid}.specimen: use house corners and plain text specimen fields.`);
      }
    }
  }

  if (hasUnsafeText(kit)) {
    style.push('Surface kit: keep copy monochrome plain text with no inline colors or HTML/script markup.');
  }

  if (kit?.motion === 'static') {
    if (!text(kit.staticReason)) moves.push('staticReason: explain why this surface kit is static.');
  } else if (obj(kit?.motion)) {
    const m = kit.motion;
    if (!keys(m, ['type', 'from', 'to', 'duration']) || !['expand-transition', 'resize-transition'].includes(m.type)
      || !seenForms.has(m.from) || !seenForms.has(m.to) || factVal(m.duration, ['ms']) === null) {
      moves.push('motion: declare "static" (with staticReason) or a transition between two declared forms with a duration fact in ms.');
    }
  } else {
    moves.push('motion: declare "static" with staticReason or a valid transition.');
  }

  if (unit && minTap !== null && minTap < PLATFORM_TAP_FLOOR[unit]) {
    measured.push(`minimum.tap: ${minTap} ${unit} is below the ${PLATFORM_TAP_FLOOR[unit]} ${unit} platform floor.`);
  }
  if (unit && minText !== null && minText < PLATFORM_TEXT_FLOOR[unit]) {
    measured.push(`minimum.text: ${minText} ${unit} is below the ${PLATFORM_TEXT_FLOOR[unit]} ${unit} legibility floor.`);
  }

  return [complete, sourced, style, moves, measured];
}

/** Resolves a rule preset kit's fact references into a plain settings patch { unit, allowance, playbook, scale }. */
export function resolvePresetSettings(kit, baseSettings = {}) {
  const facts = kit?.facts ?? {};
  const val = (id, fallback) => (Number.isFinite(facts[id]?.v) ? facts[id].v : fallback);
  const scale = kit?.scale && Array.isArray(kit.scale.bands)
    ? {
      id: kit.scale.id,
      revision: kit.scale.revision,
      baseUnit: kit.scale.baseUnit,
      bands: kit.scale.bands.map((b) => ({ label: b.label, max: val(b.max, 0) })),
    }
    : null;
  const pb = kit?.playbook ?? {};
  const playbook = {
    ...(baseSettings.playbook ?? {}),
    ...pb,
    inflight: val(pb.inflight, baseSettings.playbook?.inflight ?? 2),
    ...(scale ? { scale } : {}),
  };
  const allowance = {
    ...(baseSettings.allowance ?? {}),
    n: val(kit?.allowance?.n, baseSettings.allowance?.n ?? 10),
    route: 'preset',
    basis: kit?.allowance?.basis ?? `Preset: ${kit?.name ?? kit?.id}`,
  };
  return {
    ...baseSettings,
    unit: kit?.unit ?? baseSettings.unit ?? 'days',
    allowance,
    playbook,
  };
}

/** Mechanical checks for a rule preset kit revision. Returns [complete, sourced, guarantees, moves, comparison]. */
export function presetKitCheckProblems(kit) {
  const [complete, sourced, guarantees, moves, comparison] = CHECKS_BY_KIND.presets.map(() => []);
  const facts = obj(kit?.facts) ? kit.facts : {};
  const factVal = (id, allowedUnits = null) => {
    if (!named(id) || !Object.hasOwn(facts, id)) return null;
    const f = facts[id];
    if (!number(f?.v)) return null;
    if (allowedUnits && !allowedUnits.includes(f.unit)) return null;
    return f.v;
  };
  const allowedTop = ['v', 'id', 'preset', 'name', 'summary', 'sources', 'unit', 'scale', 'allowance', 'playbook', 'motion', 'staticReason', 'facts'];
  if (!keys(kit, allowedTop) || kit.v !== 1 || !named(kit.id) || !named(kit.preset) || !text(kit.name) || !text(kit.unit)) {
    complete.push('Rule preset: supply version 1, revision ID, preset ID, name and unit.');
  }
  if (kit?.sources !== undefined && (!Array.isArray(kit.sources) || !kit.sources.every(text))) {
    complete.push('sources: supply a list of nonempty strings.');
  }
  if (!Object.keys(facts).length || Object.keys(facts).length > 100) {
    sourced.push('facts: supply between 1 and 100 sourced numbers.');
  } else {
    checkFacts(facts, sourced, {
      units: ['days', 'points', 'hours', 'weeks', 'slices', 'orders', 'items', 'count', 'ratio', '%'],
      allowZero: false,
      maxValue: 10000,
    });
  }
  checkProseNumbers(facts, kit?.summary, 'summary', sourced);

  if (!keys(kit?.allowance, ['n', 'basis']) || factVal(kit.allowance.n) === null || !text(kit.allowance.basis)) {
    complete.push('allowance: reference a sourced fact for n and give a plain basis.');
  }
  if (kit?.scale !== undefined && kit.scale !== null) {
    const sc = kit.scale;
    if (!keys(sc, ['id', 'revision', 'baseUnit', 'bands']) || !named(sc.id) || !Number.isInteger(sc.revision) || sc.revision < 1
      || !text(sc.baseUnit) || !Array.isArray(sc.bands) || sc.bands.length < 2) {
      complete.push('scale: supply id, integer revision, baseUnit and at least two bands.');
    } else {
      let prev = 0;
      for (const band of sc.bands) {
        const bound = factVal(band?.max);
        if (!keys(band, ['label', 'max']) || !text(band.label) || bound === null) {
          complete.push(`scale.bands: each band needs a label and a sourced numeric max fact.`);
        } else if (bound <= prev) {
          complete.push(`scale.bands.${band.label}: upper bounds must strictly increase (${bound} <= ${prev}).`);
        } else {
          prev = bound;
        }
      }
    }
  }

  const pb = kit?.playbook;
  const allowedPb = ['steps', 'facts', 'required_states', 'signoff', 'template', 'words', 'acceptance', 'inflight', 'backers', 'holdOpenEngineering', 'slots', 'checklists', 'checklistDefs', 'backingRules', 'skipWhen', 'maxLines', 'writingNotes', 'outputs'];
  if (!keys(pb, allowedPb) || !Array.isArray(pb.steps) || !pb.steps.length || !pb.steps.every((s) => PRESET_STEPS.includes(s))
    || !Array.isArray(pb.facts) || !pb.facts.every(text)
    || !Array.isArray(pb.required_states) || !pb.required_states.every((s) => PRESET_STATES.includes(s))
    || !Array.isArray(pb.signoff) || !pb.signoff.every(text)
    || !PRESET_TEMPLATES.includes(pb.template)
    || typeof pb.acceptance !== 'boolean'
    || factVal(pb.inflight) === null
    || !Array.isArray(pb.backers) || !pb.backers.every(text)) {
    complete.push('playbook: supply valid steps, facts, required_states, signoff, template, acceptance, sourced inflight fact and backers.');
  } else {
    const resolved = resolvePresetSettings(kit);
    const pbCheck = validatePlaybook(resolved.playbook);
    for (const err of pbCheck.errors) {
      const target = err.guarantee || /guarantee|decide|research|backers|outputs|skipWhen/i.test(`${err.path} ${err.msg}`) ? guarantees : complete;
      target.push(`${err.path}: ${err.msg}${err.alternative ? ` ${err.alternative}` : ''}`);
    }
    for (const step of PRESET_PROTECTED_STEPS) {
      if (!pb.steps.includes(step) && !guarantees.some((m) => m.includes(step))) {
        guarantees.push(`playbook.steps: cannot remove "${step}". Research and Decide are fixed Playout guarantees.`);
      }
    }
    if ((pb.backers.length < 2 || !pb.backers.includes('product') || !pb.backers.includes('engineering'))
      && !guarantees.some((m) => m.includes('backers'))) {
      guarantees.push('playbook.backers: must require both product and engineering backing.');
    }
  }

  if (hasUnsafeText(kit)) {
    guarantees.push('Rule preset: must contain plain text only, with no scripts or executable markup.');
  }

  if (kit?.motion !== 'static' || !text(kit?.staticReason)) {
    moves.push('motion: rule presets must declare motion "static" with staticReason "Static rules · no frame".');
  }

  return [complete, sourced, guarantees, moves, comparison];
}

/** Dispatches mechanical schema checks for any kit kind. */
export function kitCheckProblemsByKind(kind, kit, ctx = {}) {
  if (kind === 'components') return kitCheckProblems(kit, ctx.targets ?? []);
  if (kind === 'devices') return deviceKitCheckProblems(kit);
  if (kind === 'surfaces') return surfaceKitCheckProblems(kit);
  if (kind === 'presets') return presetKitCheckProblems(kit);
  return [['Unknown kit kind.'], [], [], [], []];
}
