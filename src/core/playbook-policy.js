// Wave 2 · Playbook policy, schema, ownership, backing rules, ready checks, departures,
// output mapping, portable bundles, and pure trial simulation.
// Pure ESM: no Node APIs. Runs identically in server and browser.

import * as R from './record.js';
import { slotAnswerKey } from './record.js';
import { OWNER, holds } from './seats.js';
import { renderBacklog, renderSpec } from './render.js';

export const PLAYBOOK_SCHEMA_VERSION = 1;
export const BUNDLE_SCHEMA_VERSION = 1;

export const GUARANTEES = [
  'Every decision is accounted for: decided by a named person, answered by a named convention, or listed as not decided.',
  'Every decision keeps its alternatives, its reason, and who made it.',
  'Every scenario states something a user or a test can observe, in whatever format.',
  'Every hand-off states its size against the allowance, what is out of scope, and the result of the ready check.',
  'Nobody changes an agreed decision alone. One person alone is not on the list.',
  'What is known and what is assumed is stated.',
  'Everything leaves in an open format.',
  'Nothing drawn can be mistaken for the product.',
];

export const MANDATORY_STEPS = ['brief', 'research', 'decide', 'spec'];
export const SKIPPABLE_STEPS = ['scope', 'layout', 'backlog'];
export const KNOWN_STEPS = ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'];
export const FEATURE_SIZES = ['fix', 'improvement', 'feature'];
export const SLOT_LEVELS = ['scenario', 'slice'];
export const SLOT_READERS = ['product', 'engineering', 'design', 'qa', 'all'];
export const BACKING_WHEN = ['any', 'screen', 'system', 'scope', 'order', 'departure', 'high-risk'];
export const SKIP_WHEN = ['screenless', 'fix', 'single-slice'];
export const OUTPUT_FORMATS = ['open-md', 'tracker-json', 'work-order-md'];
export const OUTPUT_TRACKERS = ['GitHub', 'Linear', 'Jira', 'Shortcut', 'Custom'];
export const OUTPUT_HARNESSES = ['work-order-md', 'agent-brief-md', 'backlog-json', 'gherkin-feature'];
export const OUTPUT_SOURCE_FIELDS = [
  'id', 'title', 'feature', 'scenario', 'scenarioMarkdown', 'acceptanceCriteria', 'goal',
  'size', 'estimate', 'unit', 'sizeLabel', 'slice', 'status', 'canTake', 'touches',
  'screens', 'parts', 'blockedBy', 'doNotBuild', 'stopAndAsk', 'doneWhen',
  'specVersion', 'engineeringRefLinks', 'slotAnswers', 'footing',
];

export const CHECKLIST_ITEMS = {
  'expected-result': {
    id: 'expected-result',
    label: 'Expected result',
    evidence: ['decision', 'convention'],
    description: 'Every scenario states an observable result.',
  },
  audience: {
    id: 'audience',
    label: 'Audience',
    evidence: ['fact', 'decision', 'convention'],
    factKind: 'audience',
    description: 'Who the feature serves is confirmed.',
  },
  outcome: {
    id: 'outcome',
    label: 'Outcome',
    evidence: ['fact', 'decision', 'convention'],
    factKind: 'outcome',
    description: 'What changes and how it is measured.',
  },
  'failure-state': {
    id: 'failure-state',
    label: 'Failure state',
    evidence: ['decision', 'convention'],
    state: 'error',
    description: 'Every screen scenario says what happens when something fails.',
  },
  'empty-state': {
    id: 'empty-state',
    label: 'Empty state',
    evidence: ['decision', 'convention'],
    state: 'empty',
    description: 'Every screen scenario says what shows when empty.',
  },
  data: {
    id: 'data',
    label: 'Data',
    evidence: ['fact', 'decision', 'convention'],
    factKind: 'data',
    description: 'What data the feature reads and writes.',
  },
  platforms: {
    id: 'platforms',
    label: 'Platforms',
    evidence: ['fact', 'convention'],
    factKind: 'platforms',
    description: 'Which target platforms ship this slice.',
  },
  signoff: {
    id: 'signoff',
    label: 'Sign-offs',
    evidence: ['decision', 'convention'],
    description: 'Required engineering sign-offs are recorded.',
  },
};

export const PLAYBOOK_PARTS = {
  steps: { id: 'steps', label: 'Steps', owners: ['product', 'engineering'], joint: true, keys: ['steps'] },
  facts: { id: 'facts', label: 'Facts asked', owners: ['product'], joint: false, keys: ['facts'] },
  checklists: { id: 'checklists', label: 'Decision checklist', owners: ['product', 'engineering'], joint: true, keys: ['checklists', 'checklistDefs'] },
  words: { id: 'words', label: 'Words', owners: [], joint: false, keys: ['words'] },
  template: { id: 'template', label: 'Spec template', owners: ['product', 'engineering'], joint: true, keys: ['template'] },
  detail: { id: 'detail', label: 'Detail profile', owners: ['engineering'], joint: false, keys: ['slots', 'required_states', 'maxLines'] },
  rules: { id: 'rules', label: 'Rules', owners: ['engineering'], joint: false, keys: ['signoff', 'acceptance', 'inflight', 'stop', 'skipWhen', 'holdOpenEngineering', 'scale'] },
  backers: { id: 'backers', label: 'Required backers', owners: ['lead'], joint: false, keys: ['backers', 'backingRules'] },
  outputs: { id: 'outputs', label: 'Outputs', owners: ['engineering'], joint: false, keys: ['outputs'] },
  notes: { id: 'notes', label: 'Writing notes', owners: ['product'], joint: false, keys: ['writingNotes'] },
};

export const PLAYBOOK_PRESETS = [
  {
    id: 'sprint',
    label: 'Two-week sprint',
    description: 'Fixed two-week sprint allowance with full states, failure checklist, and tracker output mapping.',
    unit: 'points',
    allowance: { n: 8, route: 'preset', basis: 'Two-week sprint preset: 8 points fits one sprint with review margin.' },
    playbook: {
      steps: ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'],
      facts: ['audience', 'outcome', 'data', 'platforms'],
      required_states: ['empty', 'loading', 'error'],
      signoff: ['new-infrastructure', 'data-model', 'privacy'],
      template: 'gwt',
      acceptance: true,
      inflight: 2,
      backers: ['product', 'engineering'],
      checklists: {
        fix: ['expected-result'],
        improvement: ['audience', 'expected-result'],
        feature: ['audience', 'outcome', 'failure-state'],
      },
      skipWhen: [{ step: 'layout', when: 'screenless' }],
      outputs: {
        format: 'tracker-json',
        tracker: 'GitHub',
        fields: { title: 'title', body: 'scenarioMarkdown', estimate: 'size' },
        harness: 'work-order-md',
      },
    },
  },
  {
    id: 'small-batches',
    label: 'Continuous small batches',
    description: 'Small, frequent slices with lightweight checklist and screenless layout skip.',
    unit: 'days',
    allowance: { n: 5, route: 'preset', basis: 'Continuous small batches preset: 5 days keeps slices shippable in one week.' },
    playbook: {
      steps: ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'],
      facts: ['audience', 'outcome', 'platforms'],
      required_states: ['empty', 'error'],
      signoff: ['new-infrastructure', 'privacy'],
      template: 'gwt',
      acceptance: true,
      inflight: 2,
      backers: ['product', 'engineering'],
      checklists: {
        fix: ['expected-result'],
        improvement: ['expected-result'],
        feature: ['audience', 'outcome', 'expected-result'],
      },
      skipWhen: [{ step: 'layout', when: 'screenless' }],
    },
  },
  {
    id: 'fixed-appetite',
    label: 'Fixed appetite',
    description: 'Six-week cycle appetite with design backing on screen changes and one-page spec budget.',
    unit: 'days',
    allowance: { n: 15, route: 'preset', basis: 'Fixed appetite preset: 15 days shapes a bounded cycle bet.' },
    playbook: {
      steps: ['brief', 'research', 'decide', 'scope', 'layout', 'spec', 'backlog'],
      facts: ['audience', 'outcome', 'data', 'platforms', 'constraint'],
      required_states: ['empty', 'loading', 'error', 'offline'],
      signoff: ['new-infrastructure', 'data-model', 'privacy', 'navigation'],
      template: 'story',
      acceptance: true,
      inflight: 3,
      backers: ['product', 'engineering'],
      backingRules: [{ id: 'visual-design', when: 'screen', roles: ['product', 'engineering', 'design'] }],
      checklists: {
        fix: ['expected-result'],
        improvement: ['audience', 'expected-result'],
        feature: ['audience', 'outcome', 'failure-state'],
      },
      skipWhen: [{ step: 'layout', when: 'screenless' }],
      maxLines: { spec: 140, width: 80, label: 'Concise cycle pitch (140 lines at 80 chars)' },
    },
  },
];

const ID_RE = /^[a-z0-9][a-z0-9-]*$/;
const FIELD_NAME_RE = /^[a-zA-Z_][\w.-]{0,40}$/;
const UNSAFE_TEXT_RE = /(?:https?:\/\/|javascript:|data:|\$\(|`|;\s*\w|\|\||&&)/i;
const PRIVATE_KEY_RE = /^(?:.*[_-])?(?:access[_-]?key|api[_-]?key|password|passwd|token|secret|credentials?|private[_-]?key|authorization|cookie)(?:[_-].*)?$/i;

const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNonEmpty = (v) => typeof v === 'string' && v.trim().length > 0;

function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (isObject(value)) {
    return Object.fromEntries(
      Object.keys(value)
        .filter((k) => value[k] !== undefined)
        .sort()
        .map((k) => [k, canonical(value[k])]),
    );
  }
  return value;
}

function hashHex(text) {
  let h1 = 5381;
  let h2 = 2166136261;
  for (let i = 0; i < text.length; i++) {
    const c = text.charCodeAt(i);
    h1 = (Math.imul(h1, 33) ^ c) >>> 0;
    h2 = Math.imul(h2 ^ c, 16777619) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

export const stableDigest = (value) => hashHex(JSON.stringify(canonical(value ?? null)));
export const deepEqual = (a, b) => JSON.stringify(canonical(a ?? null)) === JSON.stringify(canonical(b ?? null));
// The one lookup key for slot answers lives with the slice-aware readers (record.js, slotAnswers).
export { slotAnswerKey };

// ---------- schema & guarantees validation ----------

export function validatePlaybook(playbook) {
  const errors = [];
  const fail = (path, msg, extra = {}) => errors.push({ path, msg, ...extra });

  if (!isObject(playbook)) {
    fail('playbook', 'Playbook must be an object.');
    return { ok: false, errors };
  }

  // Steps + Guarantees 1, 2, 4, 6
  if (playbook.steps !== undefined) {
    if (!Array.isArray(playbook.steps) || !playbook.steps.length) {
      fail('playbook.steps', 'Steps must be a non-empty list of step ids.');
    } else {
      const seen = new Set();
      for (let i = 0; i < playbook.steps.length; i++) {
        const s = playbook.steps[i];
        if (!KNOWN_STEPS.includes(s)) fail(`playbook.steps[${i}]`, `Unknown step "${s}".`);
        if (seen.has(s)) fail(`playbook.steps[${i}]`, `Duplicate step "${s}".`);
        seen.add(s);
      }
      if (!playbook.steps.includes('research')) {
        fail('playbook.steps', 'Research cannot be removed.', {
          guarantee: 6,
          guaranteeText: GUARANTEES[5],
          alternative: 'Keep Research on and use a shorter fix checklist or single-scenario path.',
        });
      }
      if (!playbook.steps.includes('decide')) {
        fail('playbook.steps', 'Decide cannot be removed.', {
          guarantee: 1,
          guaranteeText: GUARANTEES[0],
          alternative: 'Keep Decide on and switch off Scope or Layout for small changes.',
        });
      }
      if (!playbook.steps.includes('brief')) {
        fail('playbook.steps', 'Brief cannot be removed.', {
          guarantee: 1,
          guaranteeText: GUARANTEES[0],
          alternative: 'Keep Brief as the starting step.',
        });
      }
      if (!playbook.steps.includes('spec')) {
        fail('playbook.steps', 'Spec cannot be removed.', {
          guarantee: 4,
          guaranteeText: GUARANTEES[3],
          alternative: 'Keep Spec on and customize the template format instead.',
        });
      }
    }
  }

  // Backers + Guarantee 5
  if (playbook.backers !== undefined) {
    if (!Array.isArray(playbook.backers) || !playbook.backers.every((r) => typeof r === 'string' && ID_RE.test(r))) {
      fail('playbook.backers', 'Backers must be a list of role ids.');
    } else {
      const unique = [...new Set(playbook.backers)];
      if (unique.length < 2) {
        fail('playbook.backers', 'At least two distinct roles must back an agreed change.', {
          guarantee: 5,
          guaranteeText: GUARANTEES[4],
          alternative: 'Keep at least product and engineering in backers, and add extra roles like design or qa.',
        });
      }
      if (!unique.includes('product') || !unique.includes('engineering')) {
        fail('playbook.backers', 'Product and engineering must remain in required backers.', {
          guarantee: 5,
          guaranteeText: GUARANTEES[4],
          alternative: 'Keep product and engineering and add extra backing roles with backingRules.',
        });
      }
    }
  }

  // Slots
  if (playbook.slots !== undefined) {
    if (!Array.isArray(playbook.slots) || playbook.slots.length > 30) {
      fail('playbook.slots', 'Slots must be a list of up to 30 slot definitions.');
    } else {
      const ids = new Set();
      playbook.slots.forEach((slot, i) => {
        const p = `playbook.slots[${i}]`;
        if (!isObject(slot)) return fail(p, 'Slot must be an object.');
        if (!isNonEmpty(slot.id) || !ID_RE.test(slot.id)) fail(`${p}.id`, 'Slot id must be lowercase letters, digits, and hyphens.');
        else if (ids.has(slot.id)) fail(`${p}.id`, `Duplicate slot id "${slot.id}".`);
        else ids.add(slot.id);
        if (!isNonEmpty(slot.label) || slot.label.length > 80) fail(`${p}.label`, 'Slot label must be 1 to 80 characters.');
        if (!SLOT_LEVELS.includes(slot.level)) fail(`${p}.level`, `Slot level must be one of: ${SLOT_LEVELS.join(', ')}.`);
        if (slot.sizes !== undefined && (!Array.isArray(slot.sizes) || !slot.sizes.length || !slot.sizes.every((s) => FEATURE_SIZES.includes(s)))) {
          fail(`${p}.sizes`, `Slot sizes must be a subset of: ${FEATURE_SIZES.join(', ')}.`);
        }
        if (slot.readers !== undefined && (!Array.isArray(slot.readers) || !slot.readers.length || !slot.readers.every((r) => SLOT_READERS.includes(r)))) {
          fail(`${p}.readers`, `Slot readers must be a subset of: ${SLOT_READERS.join(', ')}.`);
        }
        if (slot.screenOnly !== undefined && typeof slot.screenOnly !== 'boolean') {
          fail(`${p}.screenOnly`, 'Slot screenOnly must be true or false.');
        }
      });
    }
  }

  // Custom checklist definitions
  if (playbook.checklistDefs !== undefined) {
    if (!isObject(playbook.checklistDefs) || Object.keys(playbook.checklistDefs).length > 30) {
      fail('playbook.checklistDefs', 'Checklist definitions must be an object with up to 30 entries.');
    } else {
      for (const [id, def] of Object.entries(playbook.checklistDefs)) {
        const p = `playbook.checklistDefs.${id}`;
        if (!ID_RE.test(id)) fail(p, 'Checklist definition id must be lowercase letters, digits, and hyphens.');
        if (!isObject(def) || !isNonEmpty(def.label) || def.label.length > 80) fail(`${p}.label`, 'Checklist item needs a label of 1 to 80 characters.');
        if (!Array.isArray(def?.evidence) || !def.evidence.length || !def.evidence.every((e) => ['decision', 'fact', 'convention'].includes(e))) {
          fail(`${p}.evidence`, 'Checklist evidence must name one or more of: decision, fact, convention.');
        }
      }
    }
  }

  // Checklists per size
  if (playbook.checklists !== undefined) {
    if (!isObject(playbook.checklists)) {
      fail('playbook.checklists', 'Checklists must be an object keyed by fix, improvement, or feature.');
    } else {
      const known = new Set([...Object.keys(CHECKLIST_ITEMS), ...Object.keys(playbook.checklistDefs ?? {})]);
      for (const [size, list] of Object.entries(playbook.checklists)) {
        if (!FEATURE_SIZES.includes(size)) {
          fail(`playbook.checklists.${size}`, `Unknown size "${size}". Use fix, improvement, or feature.`);
          continue;
        }
        if (!Array.isArray(list) || list.length > 20) {
          fail(`playbook.checklists.${size}`, 'Each size checklist must be a list of up to 20 item ids.');
          continue;
        }
        list.forEach((itemId, i) => {
          if (typeof itemId !== 'string' || !known.has(itemId)) {
            fail(`playbook.checklists.${size}[${i}]`, `Unknown checklist item "${itemId}".`);
          }
        });
      }
    }
  }

  // Backing rules
  if (playbook.backingRules !== undefined) {
    if (!Array.isArray(playbook.backingRules) || playbook.backingRules.length > 20) {
      fail('playbook.backingRules', 'Backing rules must be a list of up to 20 rules.');
    } else {
      playbook.backingRules.forEach((rule, i) => {
        const p = `playbook.backingRules[${i}]`;
        if (!isObject(rule)) return fail(p, 'Backing rule must be an object.');
        if (rule.id !== undefined && (!isNonEmpty(rule.id) || !ID_RE.test(rule.id))) {
          fail(`${p}.id`, 'Backing rule id must be lowercase letters, digits, and hyphens.');
        }
        if (!BACKING_WHEN.includes(rule.when)) {
          fail(`${p}.when`, `Backing rule predicate must be one of: ${BACKING_WHEN.join(', ')}.`);
        }
        if (!Array.isArray(rule.roles) || !rule.roles.every((r) => typeof r === 'string' && ID_RE.test(r))) {
          fail(`${p}.roles`, 'Backing rule roles must be a list of role ids.');
        } else {
          const unique = [...new Set(rule.roles)];
          if (unique.length < 2) {
            fail(`${p}.roles`, 'Every backing rule must require at least two distinct roles.', {
              guarantee: 5,
              guaranteeText: GUARANTEES[4],
              alternative: 'Require at least product and engineering, plus any extra role such as design or qa.',
            });
          }
        }
      });
    }
  }

  // Skip rules
  if (playbook.skipWhen !== undefined) {
    if (!Array.isArray(playbook.skipWhen) || playbook.skipWhen.length > 10) {
      fail('playbook.skipWhen', 'skipWhen must be a list of up to 10 rules.');
    } else {
      playbook.skipWhen.forEach((rule, i) => {
        const p = `playbook.skipWhen[${i}]`;
        if (!isObject(rule)) return fail(p, 'Skip rule must be an object.');
        if (R.PROTECTED_STEPS.includes(rule.step) || rule.step === 'brief' || rule.step === 'spec') {
          const g = rule.step === 'research' ? 6 : rule.step === 'spec' ? 4 : 1;
          fail(`${p}.step`, `Step "${rule.step}" cannot be skipped.`, {
            guarantee: g,
            guaranteeText: GUARANTEES[g - 1],
            alternative: `Only ${SKIPPABLE_STEPS.join(', ')} can be skipped conditionally.`,
          });
        } else if (!SKIPPABLE_STEPS.includes(rule.step)) {
          fail(`${p}.step`, `Step to skip must be one of: ${SKIPPABLE_STEPS.join(', ')}.`);
        }
        if (!SKIP_WHEN.includes(rule.when)) {
          fail(`${p}.when`, `Skip condition must be one of: ${SKIP_WHEN.join(', ')}.`);
        }
      });
    }
  }

  // Outputs
  if (playbook.outputs !== undefined) {
    const out = playbook.outputs;
    if (!isObject(out)) {
      fail('playbook.outputs', 'Outputs must be an object.');
    } else {
      if (out.format !== undefined && !OUTPUT_FORMATS.includes(out.format)) {
        fail('playbook.outputs.format', `Output format must be one of: ${OUTPUT_FORMATS.join(', ')}.`, {
          guarantee: 7,
          guaranteeText: GUARANTEES[6],
          alternative: 'Use open-md, tracker-json, or work-order-md.',
        });
      }
      if (out.tracker !== undefined && !OUTPUT_TRACKERS.includes(out.tracker)) {
        fail('playbook.outputs.tracker', `Tracker must be one of: ${OUTPUT_TRACKERS.join(', ')}.`);
      }
      if (out.harness !== undefined && !OUTPUT_HARNESSES.includes(out.harness)) {
        fail('playbook.outputs.harness', `Harness output must be one of: ${OUTPUT_HARNESSES.join(', ')}.`, {
          guarantee: 7,
          guaranteeText: GUARANTEES[6],
          alternative: 'Use work-order-md, agent-brief-md, backlog-json, or gherkin-feature.',
        });
      }
      if (out.url !== undefined || out.webhook !== undefined || out.command !== undefined || out.script !== undefined) {
        fail('playbook.outputs', 'Output mapping configures file fields only and never accepts a URL, webhook, command, or script.', {
          guarantee: 7,
          guaranteeText: GUARANTEES[6],
          alternative: 'Map whitelisted source fields to file keys in playbook.outputs.fields.',
        });
      }
      if (out.fields !== undefined) {
        if (!isObject(out.fields) || Object.keys(out.fields).length > 20) {
          fail('playbook.outputs.fields', 'Output fields must be an object with up to 20 mappings.');
        } else {
          for (const [targetKey, sourceField] of Object.entries(out.fields)) {
            const p = `playbook.outputs.fields.${targetKey}`;
            if (!FIELD_NAME_RE.test(targetKey) || PRIVATE_KEY_RE.test(targetKey)) {
              fail(p, `Invalid target field name "${targetKey}".`);
            }
            if (typeof sourceField !== 'string' || !OUTPUT_SOURCE_FIELDS.includes(sourceField)) {
              fail(p, `Source field "${sourceField}" is not allowed. Choose from: ${OUTPUT_SOURCE_FIELDS.join(', ')}.`);
            }
          }
        }
      }
    }
  }

  // Max lines budget
  if (playbook.maxLines !== undefined) {
    const ml = playbook.maxLines;
    if (!isObject(ml)) {
      fail('playbook.maxLines', 'maxLines must be an object.');
    } else {
      if (ml.spec !== undefined && (!Number.isInteger(ml.spec) || ml.spec < 10 || ml.spec > 2000)) {
        fail('playbook.maxLines.spec', 'maxLines.spec must be a whole number from 10 to 2000.');
      }
      if (ml.scenario !== undefined && (!Number.isInteger(ml.scenario) || ml.scenario < 3 || ml.scenario > 200)) {
        fail('playbook.maxLines.scenario', 'maxLines.scenario must be a whole number from 3 to 200.');
      }
      if (ml.width !== undefined && (!Number.isInteger(ml.width) || ml.width < 40 || ml.width > 160)) {
        fail('playbook.maxLines.width', 'maxLines.width must be a whole number from 40 to 160.');
      }
      if (ml.label !== undefined && (!isNonEmpty(ml.label) || ml.label.length > 100)) {
        fail('playbook.maxLines.label', 'maxLines.label must be 1 to 100 characters.');
      }
    }
  }

  // Writing notes (uncheckable guidance stored explicitly as Writing note)
  if (playbook.writingNotes !== undefined) {
    if (!Array.isArray(playbook.writingNotes) || playbook.writingNotes.length > 20) {
      fail('playbook.writingNotes', 'writingNotes must be a list of up to 20 notes.');
    } else {
      playbook.writingNotes.forEach((item, i) => {
        const p = `playbook.writingNotes[${i}]`;
        const text = typeof item === 'string' ? item : item?.text;
        if (!isNonEmpty(text) || text.length > 240) {
          fail(p, 'Each writing note must be 1 to 240 characters.');
        } else if (UNSAFE_TEXT_RE.test(text)) {
          fail(p, 'Writing notes must be plain guidance text without commands or URLs.');
        }
      });
    }
  }

  return { ok: errors.length === 0, errors };
}

// ---------- part ownership ----------

const KEY_TO_PART = Object.fromEntries(
  Object.values(PLAYBOOK_PARTS).flatMap((part) => part.keys.map((k) => [k, part.id])),
);

export function partForKey(key) {
  return KEY_TO_PART[key] ?? 'rules';
}

/**
 * Returns the playbook parts changed between two settings objects and any changed template files.
 * @returns {{ parts: Array<{ id, label, owners, joint, keys }>, requiredSeats: string[], jointRequired: boolean }}
 */
export function changedPlaybookParts(beforeSettings = {}, afterSettings = {}, templateFiles = []) {
  const a = beforeSettings?.playbook ?? {};
  const b = afterSettings?.playbook ?? {};
  const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
  const touched = new Map();

  for (const key of keys) {
    if (deepEqual(a[key], b[key])) continue;
    const partId = partForKey(key);
    const part = PLAYBOOK_PARTS[partId];
    if (!touched.has(partId)) touched.set(partId, { ...part, keys: [] });
    touched.get(partId).keys.push(key);
  }

  if (templateFiles.length) {
    const part = PLAYBOOK_PARTS.template;
    if (!touched.has('template')) touched.set('template', { ...part, keys: [] });
    for (const file of templateFiles) {
      if (!touched.get('template').keys.includes(file)) touched.get('template').keys.push(file);
    }
  }

  const parts = [...touched.values()];
  const requiredSeats = [...new Set(parts.flatMap((p) => p.owners))];
  const jointRequired = parts.some((p) => p.joint);
  return { parts, requiredSeats, jointRequired };
}

/**
 * Verifies whether a person (plus optional proposal approvals) satisfies ownership rules for changed parts.
 * Joint parts (steps, template, checklists) require BOTH product and engineering approvals from distinct human identities.
 */
export function checkPartOwnership({ parts, person, approvals = [] }) {
  // The Owner holds every part's seat, the joint ones included (PL-612): acting, or approving.
  const validApprovals = approvals.filter((a) => a && a.outcome === 'approve' && a.identity && a.seat);
  if (!parts.length || person?.seat === OWNER || validApprovals.some((a) => a.seat === OWNER)) return { ok: true, missing: [], reason: null };
  const bySeat = new Map();
  for (const a of validApprovals) {
    if (!bySeat.has(a.seat)) bySeat.set(a.seat, a);
  }

  const seat = person?.seat ?? null;
  const missing = [];

  for (const part of parts) {
    if (!part.owners.length) continue; // words: anyone

    if (part.joint) {
      const prod = bySeat.get('product');
      const eng = bySeat.get('engineering');
      if (!prod && !eng) {
        missing.push({ part: part.id, label: part.label, needs: ['product', 'engineering'], reason: `${part.label} requires approval from both product and engineering.` });
      } else if (!prod) {
        missing.push({ part: part.id, label: part.label, needs: ['product'], reason: `${part.label} is waiting for product approval.` });
      } else if (!eng) {
        missing.push({ part: part.id, label: part.label, needs: ['engineering'], reason: `${part.label} is waiting for engineering approval.` });
      } else if (prod.identity === eng.identity) {
        missing.push({
          part: part.id,
          label: part.label,
          needs: ['second-person'],
          reason: `${part.label} requires two distinct people (product and engineering). Waiting for a second person.`,
        });
      }
      continue;
    }

    const owner = part.owners[0];
    if (owner === 'lead') {
      if (seat !== 'lead' && !bySeat.has('lead')) {
        missing.push({ part: part.id, label: part.label, needs: ['lead'], reason: `Only the lead seat can change ${part.label.toLowerCase()}.` });
      }
    } else if (owner === 'engineering') {
      if (seat !== 'engineering' && !bySeat.has('engineering')) {
        missing.push({ part: part.id, label: part.label, needs: ['engineering'], reason: `Engineering owns ${part.label.toLowerCase()}. Ask engineering to approve or switch to engineering.` });
      }
    } else if (owner === 'product') {
      if (seat !== 'product' && !bySeat.has('product')) {
        missing.push({ part: part.id, label: part.label, needs: ['product'], reason: `Product owns ${part.label.toLowerCase()}. Ask product to approve or switch to product.` });
      }
    }
  }

  return {
    ok: missing.length === 0,
    missing,
    reason: missing[0]?.reason ?? null,
  };
}

// ---------- screenless & effective steps ----------

/**
 * Evaluates whether slice 1 is screenless.
 * Returns 'unknown' before decisions exist so Layout stays pending until decisions are generated.
 */
export function isScreenless(record) {
  if (!record?.stage?.decisions || R.allDecisions(record).length === 0) return 'unknown';
  const now = R.scenarios(record, 1);
  const hasScreenScenario = now.some((s) => s.kind === 'screen' || (s.kind === 'settled' && Boolean(s.screen)));
  const hasOpenScreenDecision = R.slicePath(record, 1).some((d) => !record.choices?.[d.id] && d.kind === 'screen');
  const hasSurface = R.surfaceInstances(record).length > 0;
  const hasAppliedSurfaceOrPerm = R.askProposals(record).some((p) =>
    p?.applied && (
      (Array.isArray(p.targets) && p.targets.some((t) => Array.isArray(t.forms) && t.forms.length > 0))
      || p.subject === 'permission'
      || p.subject === 'surface'
      || (Array.isArray(p.additions) && p.additions.some((a) => /permission|surface|widget|activity/i.test(`${a.key ?? ''} ${a.title ?? ''}`)))
    ),
  );
  const hasPermissionFlag = now.some((s) => Array.isArray(s.flags) && s.flags.includes('permission'));
  if (hasScreenScenario || hasOpenScreenDecision || hasSurface || hasAppliedSurfaceOrPerm || hasPermissionFlag) return false;
  return true;
}

export function effectiveStepsAdapter(record, project = {}, currentSteps = null, opts = {}) {
  const playbook = R.effectivePlaybook(record, project, opts);
  const baseSteps = Array.isArray(playbook.steps) && playbook.steps.length ? playbook.steps : R.DEFAULT_STEPS;
  let steps = Array.isArray(currentSteps) ? [...currentSteps] : [...baseSteps];

  if (R.briefMode(record) === 'single') steps = steps.filter((s) => s !== 'scope');

  const screenless = isScreenless(record);
  for (const rule of playbook.skipWhen ?? []) {
    if (!rule?.step || !SKIPPABLE_STEPS.includes(rule.step)) continue;
    if (rule.when === 'screenless' && rule.step === 'layout' && screenless === true) {
      steps = steps.filter((s) => s !== 'layout');
    } else if (rule.when === 'fix' && record?.brief?.size === 'fix') {
      steps = steps.filter((s) => s !== rule.step);
    } else if (rule.when === 'single-slice' && R.briefMode(record) === 'single') {
      steps = steps.filter((s) => s !== rule.step);
    }
  }

  for (const dep of R.approvedDepartures(record)) {
    if (dep.step && SKIPPABLE_STEPS.includes(dep.step)) {
      steps = steps.filter((s) => s !== dep.step);
    }
  }

  for (const keep of MANDATORY_STEPS) {
    if (baseSteps.includes(keep) && !steps.includes(keep)) steps.push(keep);
  }
  return steps;
}

// ---------- backing roles & two distinct humans ----------

export function proposalDigest(comment, outcome) {
  const version = outcome === 'keep' ? 'keep' : comment?.versions?.find((v) => v.id === outcome) ?? null;
  return stableDigest({ commentId: comment?.id ?? null, outcome, version });
}

/**
 * Resolves required backing roles for a comment thread.
 * Snapshots on the comment (`comment.requiredRoles`) win when present.
 */
export function requiredBackingRoles(record, comment, project = {}, opts = {}) {
  if (Array.isArray(comment?.requiredRoles) && comment.requiredRoles.length >= 2) {
    return [...new Set(comment.requiredRoles)];
  }
  const playbook = R.effectivePlaybook(record, project, opts);
  const roles = new Set(Array.isArray(playbook.backers) && playbook.backers.length ? playbook.backers : ['product', 'engineering']);
  roles.add('product');
  roles.add('engineering');

  const subjects = comment ? R.commentSubjects(record, comment) : [];
  const decisions = R.allDecisions(record).filter((d) => subjects.includes(d.id));
  const isScreen = comment?.on?.kind === 'screen' || comment?.on?.kind === 'part' || decisions.some((d) => d.kind === 'screen');
  const isSystem = decisions.some((d) => d.kind === 'system');
  const isScope = comment?.on?.kind === 'scope' || Boolean(comment?.versions?.some((v) => v.kind === 'cut'));
  const isOrder = comment?.on?.kind === 'order';
  const signoffFlags = new Set(playbook.signoff ?? []);
  const isHighRisk = decisions.some((d) => {
    const opt = d.options?.find((o) => o.id === record?.choices?.[d.id]?.option);
    return opt?.flags?.some((f) => signoffFlags.has(f));
  });

  for (const rule of playbook.backingRules ?? []) {
    if (!rule || !Array.isArray(rule.roles)) continue;
    const match = (rule.when === 'any')
      || (rule.when === 'screen' && isScreen)
      || (rule.when === 'system' && isSystem)
      || (rule.when === 'scope' && isScope)
      || (rule.when === 'order' && isOrder)
      || (rule.when === 'high-risk' && isHighRisk);
    if (match) for (const r of rule.roles) roles.add(r);
  }
  return [...roles];
}

/** Summarizes current backing state for a comment thread. */
export function commentBackingSummary(record, comment, project = {}, opts = {}) {
  const required = requiredBackingRoles(record, comment, project, opts);
  const outcomes = {};
  const identitiesByRole = {};
  const byRole = {};

  for (const role of required) {
    if (role === 'product' || role === 'engineering') {
      const outcome = comment?.backing?.[role] ?? null;
      const approval = comment?.roleApprovals?.[role] ?? null;
      const identity = approval?.identity ?? comment?.backedIdentity?.[role] ?? null;
      const by = approval?.by ?? comment?.backedBy?.[role] ?? null;
      const digestOk = !approval || !outcome || approval.proposalDigest === proposalDigest(comment, outcome);
      outcomes[role] = digestOk ? outcome : null;
      if (identity && outcomes[role]) identitiesByRole[role] = identity;
      if (by && outcomes[role]) byRole[role] = by;
    } else {
      const approval = comment?.roleApprovals?.[role] ?? null;
      const digestOk = approval && approval.proposalDigest === proposalDigest(comment, approval.outcome);
      outcomes[role] = digestOk ? approval.outcome : null;
      if (digestOk && approval.identity) identitiesByRole[role] = approval.identity;
      if (digestOk && approval.by) byRole[role] = approval.by;
    }
  }

  const chosen = Object.values(outcomes).filter(Boolean);
  const agreedOutcome = required.every((r) => outcomes[r] && outcomes[r] === chosen[0]) ? chosen[0] : null;
  const missingRoles = required.filter((r) => !outcomes[r] || (agreedOutcome && outcomes[r] !== agreedOutcome));
  const ids = Object.entries(identitiesByRole);
  const uniqueIdentities = new Set(ids.map(([, id]) => id));
  const duplicateIdentity = ids.length > uniqueIdentities.size;

  return {
    required,
    outcomes,
    byRole,
    identitiesByRole,
    agreedOutcome,
    missingRoles,
    duplicateIdentity,
    waitingForSecondPerson: duplicateIdentity || (ids.length === 1 && uniqueIdentities.size === 1 && missingRoles.length > 0),
    canSettle: Boolean(agreedOutcome) && missingRoles.length === 0 && !duplicateIdentity,
  };
}

export function checkBackingAdapter(record, comment, outcome, who, project) {
  if (!who?.identity) return null;
  const otherSeat = who.seat === 'product' ? 'engineering' : 'product';
  const otherId = comment?.backedIdentity?.[otherSeat] ?? comment?.roleApprovals?.[otherSeat]?.identity;
  if (otherId && otherId === who.identity && comment?.backing?.[otherSeat]) {
    return `You already backed this as ${otherSeat}. Waiting for a second person to back ${who.seat}.`;
  }
  for (const [role, approval] of Object.entries(comment?.roleApprovals ?? {})) {
    if (role !== who.seat && approval?.identity === who.identity) {
      return `You already backed this as ${role}. Waiting for a second person to back ${who.seat}.`;
    }
  }
  return null;
}

export function checkSettleAdapter(record, comment, who, project) {
  const summary = commentBackingSummary(record, comment, project);
  if (summary.duplicateIdentity) {
    return 'The same person cannot supply multiple required approvals. Waiting for a second person.';
  }
  if (summary.missingRoles.length) {
    return `Waiting for required backing from: ${summary.missingRoles.join(', ')}.`;
  }
  if (!summary.agreedOutcome) {
    return 'All required roles must back the same outcome on the same version.';
  }
  const prodId = summary.identitiesByRole.product;
  const engId = summary.identitiesByRole.engineering;
  if (prodId && engId && prodId === engId) {
    return 'Product and engineering approvals must come from two distinct people. Waiting for a second person.';
  }
  return null;
}

export const playbookPolicyAdapter = {
  effectiveSteps: effectiveStepsAdapter,
  checkBacking: checkBackingAdapter,
  checkSettle: checkSettleAdapter,
};

// ---------- feature operations (pure, returning { record, log }) ----------

function runOp(record, who, op, args, mutate) {
  const next = structuredClone(record);
  const before = mutate(next);
  next.updated = who.at;
  return {
    record: next,
    log: { at: who.at, by: who.by, seat: who.seat, op, args, ...(before === undefined ? {} : { before }) },
  };
}

function validConventionIds(record) {
  const ids = new Set();
  for (const c of record?.stage?.ground?.conventions ?? []) if (c?.id) ids.add(c.id);
  for (const l of record?.stage?.research?.settled ?? []) if (l?.id) ids.add(l.id);
  for (const l of record?.stage?.decisions?.settled ?? []) if (l?.id) ids.add(l.id);
  return ids;
}

function validDecisionRef(record, refId) {
  if (!isNonEmpty(refId)) return false;
  const [decId, optId] = String(refId).split('/');
  const dec = R.allDecisions(record).find((d) => d.id === decId);
  if (!dec) return false;
  if (optId !== undefined) return dec.options.some((o) => o.id === optId);
  return true;
}

/** Validates one slot answer against the feature record. Returns error string or null. */
export function validateSlotAnswer(record, slot, scopeId, answer) {
  if (!answer || typeof answer !== 'object') {
    return `${slot.label} is missing`;
  }
  if (!['decision', 'convention', 'na'].includes(answer.refKind)) {
    return `${slot.label} must reference a decision, a convention, or a justified N/A`;
  }
  if (answer.refKind === 'na') {
    if (!isNonEmpty(answer.naReason)) return `${slot.label} marked N/A needs a reason`;
    return null;
  }
  if (!isNonEmpty(answer.value)) {
    return `${slot.label} cannot be blank`;
  }
  if (answer.refKind === 'decision') {
    if (!validDecisionRef(record, answer.refId)) {
      return `${slot.label} references unknown decision "${answer.refId ?? ''}"`;
    }
    return null;
  }
  if (answer.refKind === 'convention') {
    const known = validConventionIds(record);
    if (!isNonEmpty(answer.refId) || !known.has(answer.refId)) {
      return `${slot.label} references unknown convention "${answer.refId ?? ''}"`;
    }
    return null;
  }
  return null;
}

/** Sets a detail profile slot answer on a feature record. */
export function setSlotAnswer(record, input, who, project = {}) {
  if (record.handoff) throw new R.Refused('Slot answers are locked once the slice is handed off.');
  if (!holds(who.seat, ['product', 'engineering', 'lead'])) {
    throw new R.Refused('Only product, engineering, or lead can answer a detail slot.');
  }
  const playbook = R.effectivePlaybook(record, project);
  const slot = (playbook.slots ?? []).find((s) => s.id === input?.slot);
  if (!slot) throw new R.Refused(`There is no playbook slot "${input?.slot ?? ''}".`);

  const scopeId = isNonEmpty(input.scopeId) ? input.scopeId.trim() : (slot.level === 'slice' ? 'slice-1' : '');
  if (!scopeId) throw new R.Refused('Name the scenario or slice scope for this slot.');
  if (slot.level === 'scenario') {
    const exists = R.scenarios(record, 1).some((s) => s.id === scopeId) || R.allDecisions(record).some((d) => d.id === scopeId);
    if (!exists) throw new R.Refused(`There is no scenario "${scopeId}" in slice ${R.sliceNumber(record)}.`);
  }

  const entry = {
    slot: slot.id,
    scopeId,
    value: typeof input.value === 'string' ? input.value.trim() : '',
    refKind: input.refKind,
    ...(isNonEmpty(input.refId) ? { refId: input.refId.trim() } : {}),
    ...(isNonEmpty(input.naReason) ? { naReason: input.naReason.trim() } : {}),
    by: who.by,
    at: who.at,
  };
  const err = validateSlotAnswer(record, slot, scopeId, entry);
  if (err) throw new R.Refused(`${err}.`);

  // Each slice answers its own slots; earlier slices' answers stay on the record (record.js, withSlotAnswer).
  const before = R.slotAnswers(record)[slotAnswerKey(slot.id, scopeId)];
  return runOp(record, who, 'set-slot-answer', { slot: slot.id, scopeId, refKind: entry.refKind, refId: entry.refId ?? null }, (next) => {
    next.slotAnswers = R.withSlotAnswer(next, entry);
    return before;
  });
}

const GUARANTEED_RULES = {
  research: { guarantee: 6, alternative: 'Keep Research on and use a fix checklist for small work.' },
  decide: { guarantee: 1, alternative: 'Keep Decide on and skip Layout or Scope where allowed.' },
  brief: { guarantee: 1, alternative: 'Keep Brief as the entry point.' },
  spec: { guarantee: 4, alternative: 'Keep Spec on and adjust the spec template instead.' },
  'two-backers': { guarantee: 5, alternative: 'Keep at least two distinct human backers.' },
  'observable-then': { guarantee: 3, alternative: 'Keep an observable result on every scenario.' },
  'open-format': { guarantee: 7, alternative: 'Keep open-format exports beside mapped outputs.' },
  assumptions: { guarantee: 6, alternative: 'Keep assumptions disclosed on every hand-off.' },
  'wireframe-footing': { guarantee: 8, alternative: 'Keep wireframe drafts visually distinct from production.' },
};

/** Requests a per-feature playbook departure. Rejects anything that weakens a fixed guarantee. */
export function requestDeparture(record, input, who, project = {}) {
  if (record.handoff) throw new R.Refused('Departures cannot be requested after hand-off.');
  if (!holds(who.seat, ['product', 'engineering', 'lead'])) {
    throw new R.Refused('Only product, engineering, or lead can request a departure.');
  }
  const step = isNonEmpty(input?.step) ? input.step.trim() : undefined;
  const rule = isNonEmpty(input?.rule) ? input.rule.trim() : undefined;
  const reason = isNonEmpty(input?.reason) ? input.reason.trim() : '';
  const scope = isNonEmpty(input?.scope) ? input.scope.trim() : 'slice-1';

  if (!step && !rule) throw new R.Refused('Name the step or rule this feature departs from.');
  if (!reason) throw new R.Refused('State the reason for the departure.');

  const blocked = (step && GUARANTEED_RULES[step]) || (rule && GUARANTEED_RULES[rule]);
  if (blocked) {
    throw new R.Refused(
      `Cannot depart from "${step ?? rule}": Playout keeps guarantee ${blocked.guarantee} (${GUARANTEES[blocked.guarantee - 1]}) Instead: ${blocked.alternative}`,
    );
  }
  if (step && !SKIPPABLE_STEPS.includes(step)) {
    throw new R.Refused(`Step "${step}" cannot be departed from. Only ${SKIPPABLE_STEPS.join(', ')} allow departures.`);
  }

  const playbook = R.effectivePlaybook(record, project);
  const depRules = (playbook.backingRules ?? []).filter((r) => r.when === 'departure').flatMap((r) => r.roles);
  const requiredRoles = [...new Set(['product', 'engineering', ...depRules])];
  const id = `dep-${(record.departures?.length ?? 0) + 1}`;
  const departure = {
    id,
    ...(step ? { step } : {}),
    ...(rule ? { rule } : {}),
    scope,
    // It holds for this slice only (record.js, sliceDepartures).
    slice: R.sliceNumber(record),
    reason,
    requiredRoles,
    requested: { by: who.by, seat: who.seat, ...(who.identity ? { identity: who.identity } : {}), at: who.at },
    approvals: {},
    status: 'pending',
  };
  return runOp(record, who, 'request-departure', { id, step: step ?? null, rule: rule ?? null, scope, reason }, (next) => {
    next.departures = [...(next.departures ?? []), departure];
  });
}

/** Approves or rejects a pending feature departure, enforcing required roles and distinct human identities. */
export function approveDeparture(record, departureId, decision = 'approved', who, project = {}, assignedRoles = []) {
  if (record.handoff) throw new R.Refused('Departures are locked once the slice is handed off.');
  if (!['approved', 'rejected'].includes(decision)) throw new R.Refused('Choose approved or rejected.');
  const list = record.departures ?? [];
  const current = list.find((d) => d.id === departureId);
  if (!current) throw new R.Refused(`There is no departure "${departureId}".`);
  if (current.status !== 'pending') throw new R.Refused(`Departure "${departureId}" is already ${current.status}.`);
  const asked = R.departureSlice(record, current);
  if (asked !== R.sliceNumber(record)) {
    throw new R.Refused(`This request was ${asked ? `for slice ${asked}` : 'for an earlier slice'}. Ask again for slice ${R.sliceNumber(record)}.`);
  }

  const required = current.requiredRoles?.length ? current.requiredRoles : ['product', 'engineering'];
  // The Owner approves, or rejects, for every required role at once (PL-612).
  if (who.seat === OWNER) {
    return runOp(record, who, 'approve-departure', { id: departureId, role: OWNER, decision }, (next) => {
      const target = next.departures.find((d) => d.id === departureId);
      const before = structuredClone(target);
      if (decision === 'rejected') {
        target.status = 'rejected';
        target.rejected = { by: who.by, seat: who.seat, role: OWNER, at: who.at };
        return before;
      }
      const approval = { by: who.by, seat: who.seat, ...(who.identity ? { identity: who.identity } : {}), at: who.at };
      target.approvals = { ...(target.approvals ?? {}), ...Object.fromEntries(required.map((r) => [r, { ...approval, role: r }])) };
      target.status = 'approved';
      target.approved = { by: `${who.by} (owner)`, at: who.at };
      return before;
    });
  }
  const role = required.includes(who.role) ? who.role
    : required.includes(who.seat) ? who.seat
    : assignedRoles.find((r) => required.includes(r)) ?? null;
  if (!role) throw new R.Refused(`Departure approval requires one of: ${required.join(', ')}.`);

  if (decision === 'approved' && who.identity) {
    for (const [otherRole, existing] of Object.entries(current.approvals ?? {})) {
      if (otherRole !== role && existing?.identity === who.identity) {
        throw new R.Refused(`You already approved this departure as ${otherRole}. Waiting for a second person.`);
      }
    }
  }

  return runOp(record, who, 'approve-departure', { id: departureId, role, decision }, (next) => {
    const target = next.departures.find((d) => d.id === departureId);
    const before = structuredClone(target);
    if (decision === 'rejected') {
      target.status = 'rejected';
      target.rejected = { by: who.by, seat: who.seat, role, at: who.at };
      return before;
    }
    target.approvals = {
      ...(target.approvals ?? {}),
      [role]: { by: who.by, seat: who.seat, role, ...(who.identity ? { identity: who.identity } : {}), at: who.at },
    };
    const allMet = required.every((r) => Boolean(target.approvals[r]));
    if (allMet) {
      const ids = Object.values(target.approvals).map((a) => a.identity).filter(Boolean);
      if (ids.length && new Set(ids).size < required.length) {
        throw new R.Refused('Departure approval requires distinct people for each required role.');
      }
      target.status = 'approved';
      target.approved = {
        by: required.map((r) => `${target.approvals[r].by} (${r})`).join(' and '),
        at: who.at,
      };
    }
    return before;
  });
}

/** Records a backing decision for a custom backing role (e.g. design, qa) on an open comment thread. */
export function backRole(record, commentId, role, outcome, who, project = {}, assignedRoles = []) {
  if (!isNonEmpty(role) || !ID_RE.test(role)) throw new R.Refused('Give a valid backing role id.');
  const target = (record.comments ?? []).find((c) => c.id === commentId);
  if (!target) throw new R.Refused(`There is no comment "${commentId}".`);
  if (R.closedWhy(target)) throw new R.Refused(R.closedWhy(target));
  if (outcome !== 'keep' && !target.versions.some((v) => v.id === outcome)) {
    throw new R.Refused(`There is no version "${outcome}" to back.`);
  }
  const required = requiredBackingRoles(record, target, project);
  if (!required.includes(role)) {
    throw new R.Refused(`Role "${role}" is not required on this thread. Required: ${required.join(', ')}.`);
  }
  const isCore = role === 'product' || role === 'engineering';
  const owner = who.seat === OWNER; // holds every role, and is not waiting for anyone (PL-612)
  if (isCore && !owner && who.seat !== role) {
    throw new R.Refused(`Switch to the ${role} seat to back as ${role}.`);
  }
  if (!isCore && !owner && !assignedRoles.includes(role)) {
    throw new R.Refused(`Only a person assigned the "${role}" backing role can back as ${role}.`);
  }

  if (who.identity && !owner) {
    for (const [seat, id] of Object.entries(target.backedIdentity ?? {})) {
      if (seat !== role && id === who.identity && target.backing?.[seat]) {
        throw new R.Refused(`You already backed this as ${seat}. Waiting for a second person to back ${role}.`);
      }
    }
    for (const [otherRole, approval] of Object.entries(target.roleApprovals ?? {})) {
      if (otherRole !== role && approval?.identity === who.identity) {
        throw new R.Refused(`You already backed this as ${otherRole}. Waiting for a second person to back ${role}.`);
      }
    }
  }

  const digest = proposalDigest(target, outcome);
  return runOp(record, who, 'back-role', { comment: commentId, role, outcome, proposalDigest: digest }, (next) => {
    const c = next.comments.find((x) => x.id === commentId);
    if (!Array.isArray(c.requiredRoles)) c.requiredRoles = required;
    c.roleApprovals = {
      ...(c.roleApprovals ?? {}),
      [role]: {
        identity: who.identity ?? `${who.seat}:${who.by}`,
        by: who.by,
        seat: who.seat,
        role,
        outcome,
        proposalDigest: digest,
        at: who.at,
      },
    };
    if (isCore) {
      c.backing[role] = outcome;
      c.backedBy[role] = who.by;
      if (who.identity) (c.backedIdentity ??= {})[role] = who.identity;
    }
  });
}

/** Pins the effective playbook version onto an active/legacy draft slice so future project edits do not shift it. */
export function pinPlaybook(record, project = {}, revision = null, who = { by: 'Playout', seat: 'lead', at: new Date().toISOString() }) {
  if (record.handoff) throw new R.Refused('A handed-off slice already has its playbook frozen.');
  const playbook = structuredClone(R.effectivePlaybook(record, project));
  const pin = {
    v: PLAYBOOK_SCHEMA_VERSION,
    revision: revision ?? project.revision ?? stableDigest(playbook),
    playbook,
    templateText: project?.templateText ?? null,
    scale: R.priceScaleFor(record, project),
  };
  return runOp(record, who, 'pin-playbook', { revision: pin.revision }, (next) => {
    const before = next.playbookPin;
    next.playbookPin = pin;
    return before;
  });
}

// ---------- ready checks (slots, checklists, maxLines) ----------

export function countWrappedLines(text, width = 80) {
  const maxW = Math.max(20, Number(width) || 80);
  const rawLines = String(text ?? '').replace(/\r\n/g, '\n').split('\n');
  let total = 0;
  for (const line of rawLines) {
    if (!line.length) {
      total += 1;
      continue;
    }
    total += Math.ceil(line.length / maxW);
  }
  return total;
}

function applicableSlotsFor(record, playbook) {
  const size = record?.brief?.size ?? 'feature';
  const slots = (playbook?.slots ?? []).filter((s) => !s.sizes?.length || s.sizes.includes(size));
  const decided = R.scenarios(record, 1);
  const expected = [];
  for (const slot of slots) {
    if (slot.level === 'slice') {
      expected.push({ slot, scopeId: 'slice-1', scopeTitle: record?.title || `Slice ${R.sliceNumber(record ?? {})}` });
    } else {
      const targets = slot.screenOnly ? decided.filter((s) => s.kind === 'screen') : decided;
      for (const s of targets) {
        expected.push({ slot, scopeId: s.id, scopeTitle: s.title });
      }
    }
  }
  return expected;
}

function evaluateChecklistItem(record, playbook, itemId) {
  const def = CHECKLIST_ITEMS[itemId] ?? playbook?.checklistDefs?.[itemId];
  if (!def) return { id: itemId, label: itemId, pass: false, detail: `Unknown checklist item "${itemId}"` };
  const decided = R.scenarios(record, 1);
  const facts = R.allFacts(record);

  if (itemId === 'expected-result') {
    const missing = decided.filter((s) => !isNonEmpty(s.then));
    return {
      id: itemId,
      label: def.label,
      pass: decided.length > 0 && missing.length === 0,
      detail: !decided.length ? 'No decided scenario yet' : missing.length ? missing.map((s) => `"${s.title}" lacks an expected result`).join('; ') : 'Covered',
    };
  }
  if (itemId === 'signoff') {
    const flags = decided.flatMap((s) => (s.flags ?? [])
      .filter((f) => !playbook.signoff || playbook.signoff.includes(f))
      .map((f) => ({ s, f })));
    const unsigned = flags.filter(({ s, f }) => !(record.signoffs ?? []).some((x) => x.decision === s.id && x.option === s.option && x.flag === f));
    return {
      id: itemId,
      label: def.label,
      pass: unsigned.length === 0,
      detail: unsigned.length ? unsigned.map(({ s, f }) => `"${s.title}" needs ${f} sign-off`).join('; ') : 'Covered',
    };
  }
  if (def.factKind) {
    const matching = facts.filter((f) => f.kind === def.factKind);
    const confirmed = matching.length > 0 && matching.every((f) => record.facts?.[f.id]?.state === 'confirmed');
    const byMeasure = def.factKind === 'outcome' && isNonEmpty(R.measure(record));
    const ok = confirmed || byMeasure;
    return {
      id: itemId,
      label: def.label,
      pass: ok,
      detail: ok ? 'Confirmed' : `${def.label} is not confirmed yet`,
    };
  }
  if (def.state) {
    const screens = decided.filter((s) => s.kind === 'screen');
    const missing = screens.filter((s) => !(s.states ?? []).some((st) => st.s === def.state && isNonEmpty(st.text)));
    return {
      id: itemId,
      label: def.label,
      pass: missing.length === 0,
      detail: missing.length ? missing.map((s) => `"${s.title}" is missing the ${def.state} state`).join('; ') : 'Covered',
    };
  }
  if (def.slotId) {
    const answers = R.slotAnswers(record);
    const slot = (playbook.slots ?? []).find((s) => s.id === def.slotId);
    if (!slot) return { id: itemId, label: def.label, pass: false, detail: `Requires slot "${def.slotId}"` };
    const reqs = applicableSlotsFor(record, { slots: [slot] });
    const bad = reqs.filter((r) => validateSlotAnswer(record, r.slot, r.scopeId, answers[slotAnswerKey(r.slot.id, r.scopeId)]));
    return {
      id: itemId,
      label: def.label,
      pass: bad.length === 0,
      detail: bad.length ? bad.map((b) => `${b.scopeTitle}: ${slot.label} missing`).join('; ') : 'Covered',
    };
  }
  return { id: itemId, label: def.label, pass: true, detail: 'Covered' };
}

/**
 * Extra ready-check lines registered via `registerReadyCheck('playbook', playbookReadyChecks)`.
 * Emits nothing for legacy records/projects that do not configure slots, checklists, or maxLines.
 */
export function playbookReadyChecks(record, project = {}, opts = {}) {
  const effectiveProject = R.settingsForSlice(record, project, opts);
  const playbook = R.effectivePlaybook(record, effectiveProject, opts);
  const lines = [];

  // 1. Detail profile slots
  const expected = applicableSlotsFor(record, playbook);
  if (expected.length) {
    const answers = R.slotAnswers(record);
    const problems = [];
    const items = [];
    for (const { slot, scopeId, scopeTitle } of expected) {
      const key = slotAnswerKey(slot.id, scopeId);
      const answer = answers[key] ?? answers[`${scopeId}/${slot.id}`] ?? null;
      const err = validateSlotAnswer(record, slot, scopeId, answer);
      if (err) {
        const readers = slot.readers?.length ? slot.readers.join(', ') : 'all';
        const lineText = `${scopeTitle} · ${err} (${readers})`;
        problems.push(lineText);
        items.push({
          slotId: slot.id,
          label: slot.label,
          scopeId,
          scopeTitle,
          readers: slot.readers ?? ['all'],
          reason: err,
          jumpLabel: `${scopeTitle} · ${slot.label} missing`,
        });
      }
    }
    lines.push({
      id: 'playbook-slots',
      label: 'Detail profile slots filled',
      pass: problems.length === 0,
      detail: problems.length ? problems.join('; ') : `${expected.length} of ${expected.length} filled`,
      ...(items.length ? { items } : {}),
    });
  }

  // 2. Size-specific decision checklist
  const size = record?.brief?.size ?? 'feature';
  const checklist = playbook?.checklists?.[size];
  if (Array.isArray(checklist) && checklist.length) {
    const results = checklist.map((itemId) => evaluateChecklistItem(record, playbook, itemId));
    const failing = results.filter((r) => !r.pass);
    lines.push({
      id: 'playbook-checklist',
      label: `${size.charAt(0).toUpperCase() + size.slice(1)} checklist complete`,
      pass: failing.length === 0,
      detail: failing.length ? failing.map((f) => `${f.label}: ${f.detail}`).join('; ') : `${results.length} of ${results.length} checked`,
      items: results,
    });
  }

  // 3. Rendered length / one-page budget
  if (playbook?.maxLines && !opts._measuringLength && record?.stage?.decisions) {
    const width = playbook.maxLines.width ?? 80;
    const problems = [];
    let specLines = 0;
    try {
      const rendered = renderSpec(record, effectiveProject, { ...opts, _measuringLength: true });
      specLines = countWrappedLines(rendered, width);
      if (playbook.maxLines.spec && specLines > playbook.maxLines.spec) {
        const ruleName = playbook.maxLines.label || `${playbook.maxLines.spec} lines at ${width} chars`;
        problems.push(`Spec is ${specLines} lines, over ${ruleName}`);
      }
    } catch {
      // Missing template is reported elsewhere
    }
    if (playbook.maxLines.scenario) {
      for (const s of R.scenarios(record, 1)) {
        const text = `${s.title}\nGiven ${s.given}\nWhen ${s.when}\nThen ${s.then}\n${(s.states ?? []).map((x) => `${x.s}: ${x.text}`).join('\n')}`;
        const n = countWrappedLines(text, width);
        if (n > playbook.maxLines.scenario) {
          problems.push(`"${s.title}" is ${n} lines (limit ${playbook.maxLines.scenario} at ${width} chars)`);
        }
      }
    }
    const budgetLabel = playbook.maxLines.label || (playbook.maxLines.spec ? `${playbook.maxLines.spec} lines at ${width} chars` : `${playbook.maxLines.scenario} lines per scenario`);
    lines.push({
      id: 'playbook-length',
      label: 'Within length limit',
      pass: problems.length === 0,
      detail: problems.length ? problems.join('; ') : `${specLines} lines (${budgetLabel})`,
    });
  }

  return lines;
}

// ---------- render extensions & mapped outputs ----------

export function playbookRenderExtension() {
  return {
    context(record, project, _base, opts) {
      const playbook = R.effectivePlaybook(record, project, opts);
      const departures = R.approvedDepartures(record);
      const answers = R.slotAnswers(record);
      const notes = (playbook.writingNotes ?? []).map((n) => ({
        label: 'Writing note',
        text: typeof n === 'string' ? n : n.text,
      }));
      return {
        departures,
        hasDepartures: departures.length > 0,
        slotAnswersList: Object.values(answers),
        hasSlotAnswers: Object.keys(answers).length > 0,
        writingNotes: notes,
        hasWritingNotes: notes.length > 0,
        screenlessState: isScreenless(record),
      };
    },
    specBlocks(record, project, _context, opts) {
      const effectiveProject = R.settingsForSlice(record, project, opts);
      const playbook = R.effectivePlaybook(record, effectiveProject, opts);
      const blocks = [];

      // Detail profile slots (filled, justified N/A, or omitted)
      const expected = applicableSlotsFor(record, playbook);
      if (expected.length) {
        const answers = R.slotAnswers(record);
        const rows = expected.map(({ slot, scopeId, scopeTitle }) => {
          const ans = answers[slotAnswerKey(slot.id, scopeId)] ?? answers[`${scopeId}/${slot.id}`];
          if (!ans) return `- **${scopeTitle} · ${slot.label}** (${(slot.readers ?? ['all']).join(', ')}): Omitted`;
          if (ans.refKind === 'na') return `- **${scopeTitle} · ${slot.label}**: Does not apply, because ${ans.naReason}`;
          return `- **${scopeTitle} · ${slot.label}**: ${ans.value} (${ans.refKind}: ${ans.refId})`;
        });
        blocks.push(['## Detail profile', '', ...rows].join('\n'));
      }

      // Approved departures
      const departures = R.approvedDepartures(record);
      if (departures.length) {
        const rows = departures.map((d) => {
          const what = d.step ? `Skip ${d.step}` : `Depart from ${d.rule}`;
          // "slice-1" is the scope id of the slice being built, which may be slice 2 or later: name its number.
          const scope = d.scope === 'slice-1' ? `slice ${R.departureSlice(record, d)}` : d.scope;
          return `- **${what}** (${scope}): ${String(d.reason).replace(/\.+$/, '')}. Approved by ${d.approved?.by ?? 'team'}.`;
        });
        blocks.push(['## Playbook departures', '', ...rows].join('\n'));
      }

      // Writing notes
      const notes = playbook.writingNotes ?? [];
      if (notes.length) {
        const rows = notes.map((n) => `- **Writing note:** ${typeof n === 'string' ? n : n.text}`);
        blocks.push(['## Writing notes', '', ...rows].join('\n'));
      }

      return blocks;
    },
    orderSections(record, project, item, _context, opts) {
      const effectiveProject = R.settingsForSlice(record, project, opts);
      const playbook = R.effectivePlaybook(record, effectiveProject, opts);
      const out = [];
      if (opts?.lean) {
        // Only what a builder reads and a person filled in. Departures and empty slots stay with people.
        const answers = R.slotAnswers(record);
        const rows = applicableSlotsFor(record, playbook)
          .filter((e) => e.scopeId === 'slice-1' || e.scopeId === item.scenario?.id)
          .filter(({ slot }) => (slot.readers ?? ['all']).some((r) => r === 'all' || r === 'engineering'))
          .flatMap(({ slot, scopeId }) => {
            const ans = answers[slotAnswerKey(slot.id, scopeId)];
            return ans && ans.refKind !== 'na' ? [`- ${slot.label}: ${ans.value}`] : [];
          });
        return rows.length ? ['## Details', '', ...rows, ''] : [];
      }
      const expected = applicableSlotsFor(record, playbook)
        .filter((e) => e.scopeId === 'slice-1' || e.scopeId === item.scenario?.id);
      if (expected.length) {
        const answers = R.slotAnswers(record);
        const rows = expected.map(({ slot, scopeId }) => {
          const ans = answers[slotAnswerKey(slot.id, scopeId)];
          if (!ans) return `- ${slot.label}: Omitted`;
          if (ans.refKind === 'na') return `- ${slot.label}: Does not apply (${ans.naReason})`;
          return `- ${slot.label}: ${ans.value} (${ans.refKind}: ${ans.refId})`;
        });
        out.push('## Detail profile', '', ...rows, '');
      }
      const departures = R.approvedDepartures(record);
      if (departures.length) {
        out.push('## Playbook departures', '', ...departures.map((d) => `- ${d.step ? `Skip ${d.step}` : d.rule}: ${d.reason} (${d.approved?.by ?? 'approved'})`), '');
      }
      return out;
    },
    backlogFields(record, project, backlog, _context, opts = {}) {
      if (opts._inMapWorkOrders) return {};
      const effectiveProject = R.settingsForSlice(record, project, opts);
      const playbook = R.effectivePlaybook(record, effectiveProject, opts);
      const extra = {};
      const departures = R.approvedDepartures(record);
      if (departures.length) extra.playbook_departures = departures;
      const answers = R.slotAnswers(record);
      if (Object.keys(answers).length) extra.slot_answers = answers;
      if (playbook.outputs && Object.keys(playbook.outputs).length) {
        extra.mapped_outputs = mapWorkOrders(record, effectiveProject, { ...opts, backlog });
      }
      return extra;
    },
    briefSections(record, project, _context, opts) {
      const effectiveProject = R.settingsForSlice(record, project, opts);
      const playbook = R.effectivePlaybook(record, effectiveProject, opts);
      const out = [];
      const notes = playbook.writingNotes ?? [];
      if (notes.length) {
        out.push('## Writing notes', '', ...notes.map((n) => `- Writing note: ${typeof n === 'string' ? n : n.text}`), '');
      }
      return out;
    },
  };
}

/** Maps a feature's work orders (or scenarios when no plan exists yet) using playbook.outputs.fields. */
export function mapWorkOrders(record, project = {}, opts = {}) {
  const effectiveProject = R.settingsForSlice(record, project, opts);
  const playbook = R.effectivePlaybook(record, effectiveProject, opts);
  const outputs = playbook.outputs ?? null;
  if (!outputs) return null;

  const format = OUTPUT_FORMATS.includes(outputs.format) ? outputs.format : 'tracker-json';
  const tracker = OUTPUT_TRACKERS.includes(outputs.tracker) ? outputs.tracker : 'GitHub';
  const harness = OUTPUT_HARNESSES.includes(outputs.harness) ? outputs.harness : 'work-order-md';
  const fields = isObject(outputs.fields) && Object.keys(outputs.fields).length
    ? outputs.fields
    : { title: 'title', body: 'scenarioMarkdown', estimate: 'size' };

  const scale = R.priceScaleFor(record, effectiveProject, opts);
  const unit = effectiveProject.unit ?? 'days';
  const answers = R.slotAnswers(record);
  const engLinks = R.engineeringRefsForSlice(record, 1)
    .filter((r) => r.link)
    .map((r) => `${r.owner ? `${r.owner}: ` : ''}${r.link}`);

  let rawItems = [];
  if (record?.stage?.plan?.orders?.length) {
    const backlog = opts.backlog ?? renderBacklog(record, effectiveProject, { ...opts, _inMapWorkOrders: true });
    rawItems = backlog.work_orders.map((wo) => {
      const scenarioSlots = Object.values(answers).filter((a) => a.scopeId === 'slice-1' || a.scopeId === wo.scenario);
      const criteria = wo.given ? `Given ${wo.given}\nWhen ${wo.when}\nThen ${wo.then}` : wo.goal;
      const scenarioMd = [
        `### ${wo.title}`,
        criteria,
        ...(scenarioSlots.length ? ['', ...scenarioSlots.map((a) => `- ${a.slot}: ${a.refKind === 'na' ? `N/A (${a.naReason})` : a.value}`)] : []),
        ...(engLinks.length ? ['', 'Engineering records:', ...engLinks.map((l) => `- ${l}`)] : []),
      ].join('\n');
      return {
        id: wo.id,
        title: wo.title,
        feature: record.title,
        scenario: wo.scenario ?? '',
        scenarioMarkdown: scenarioMd,
        acceptanceCriteria: criteria,
        goal: wo.goal,
        size: wo.estimate,
        estimate: wo.estimate,
        unit,
        sizeLabel: R.formatSize(wo.estimate, { unit, scale }),
        slice: 1,
        status: wo.status,
        canTake: wo.can_take,
        touches: wo.touches,
        screens: wo.screens,
        parts: wo.parts,
        blockedBy: wo.blocked_by.map((b) => b.id),
        doNotBuild: wo.do_not_build,
        stopAndAsk: wo.stop_and_ask,
        doneWhen: wo.done,
        specVersion: wo.spec_version,
        engineeringRefLinks: engLinks,
        slotAnswers: scenarioSlots,
        footing: backlog.footing,
      };
    });
  } else {
    rawItems = R.scenarios(record, 1).map((s) => {
      const scenarioSlots = Object.values(answers).filter((a) => a.scopeId === 'slice-1' || a.scopeId === s.id);
      const criteria = `Given ${s.given}\nWhen ${s.when}\nThen ${s.then}`;
      return {
        id: s.id,
        title: s.title,
        feature: record.title,
        scenario: s.id,
        scenarioMarkdown: `${criteria}${engLinks.length ? `\n\nEngineering records:\n${engLinks.map((l) => `- ${l}`).join('\n')}` : ''}`,
        acceptanceCriteria: criteria,
        goal: s.then,
        size: s.cost?.n ?? 0,
        estimate: s.cost?.n ?? 0,
        unit,
        sizeLabel: R.formatSize(s.cost?.n ?? 0, { unit, scale }),
        slice: 1,
        status: record.handoff ? 'handed-off' : 'draft',
        canTake: 'either',
        touches: [],
        screens: s.screen ? [s.screen] : [],
        parts: [],
        blockedBy: [],
        doNotBuild: [],
        stopAndAsk: [],
        doneWhen: [s.then],
        specVersion: R.specVersion(record),
        engineeringRefLinks: engLinks,
        slotAnswers: scenarioSlots,
        footing: R.footingLine(record),
      };
    });
  }

  const items = rawItems.map((src) => {
    const mapped = {};
    for (const [targetKey, sourceField] of Object.entries(fields)) {
      if (OUTPUT_SOURCE_FIELDS.includes(sourceField)) mapped[targetKey] = src[sourceField];
    }
    return mapped;
  });

  return { format, tracker, harness, fields, items };
}

export function renderMappedOutputsMarkdown(mapped) {
  if (!mapped?.items?.length) return '';
  const lines = [`# Mapped work orders (${mapped.tracker} · ${mapped.format})`, ''];
  mapped.items.forEach((item, i) => {
    lines.push(`## ${i + 1}. ${item.title ?? item.id ?? `Item ${i + 1}`}`, '');
    for (const [k, v] of Object.entries(item)) {
      if (k === 'title') continue;
      const val = Array.isArray(v) ? v.map((x) => (typeof x === 'string' ? x : JSON.stringify(x))).join(', ') : String(v ?? '');
      lines.push(`- **${k}:** ${val}`);
    }
    lines.push('');
  });
  return `${lines.join('\n').trim()}\n`;
}

// ---------- diff & portable bundle ----------

const FIELD_LABELS = {
  steps: 'Steps',
  facts: 'Facts asked',
  required_states: 'Required states',
  signoff: 'Sign-off areas',
  template: 'Spec template',
  words: 'Team words',
  acceptance: 'Engineer accepts hand-off',
  inflight: 'Work orders in flight',
  backers: 'Required backers',
  stop: 'Stop and ask reasons',
  slots: 'Detail profile slots',
  checklists: 'Decision checklists',
  checklistDefs: 'Custom checklist items',
  backingRules: 'Backing rules',
  skipWhen: 'Conditional step skips',
  outputs: 'Output mapping',
  maxLines: 'Length limit',
  writingNotes: 'Writing notes',
  holdOpenEngineering: 'Hold open engineering decisions',
  scale: 'Price scale',
};

function summarizeValue(v) {
  if (v === undefined || v === null) return 'Not set';
  if (typeof v === 'boolean') return v ? 'On' : 'Off';
  if (typeof v === 'string' || typeof v === 'number') return String(v);
  if (Array.isArray(v)) {
    if (!v.length) return 'None';
    return v.map((x) => (isObject(x) ? (x.label || x.id || x.step || x.when || x.text || JSON.stringify(x)) : String(x))).join(', ');
  }
  if (isObject(v)) {
    if (v.bands) return `${v.id || 'scale'} (${v.bands.map((b) => `${b.label} <= ${b.max}`).join(', ')})`;
    if (v.tracker || v.format) return [v.tracker, v.format, v.harness].filter(Boolean).join(' · ');
    return Object.entries(v).map(([k, val]) => `${k}: ${summarizeValue(val)}`).join('; ') || 'None';
  }
  return String(v);
}

/** Named field diff between two playbooks, annotated with part ownership. */
export function diffPlaybooks(beforePlaybook = {}, afterPlaybook = {}, templateChanges = []) {
  const keys = [...new Set([...Object.keys(beforePlaybook ?? {}), ...Object.keys(afterPlaybook ?? {})])].sort();
  const diffs = [];
  for (const key of keys) {
    if (deepEqual(beforePlaybook?.[key], afterPlaybook?.[key])) continue;
    const partId = partForKey(key);
    const part = PLAYBOOK_PARTS[partId];
    diffs.push({
      key: `playbook.${key}`,
      field: key,
      part: part.id,
      partLabel: part.label,
      owners: part.owners,
      joint: part.joint,
      label: FIELD_LABELS[key] ?? key,
      before: summarizeValue(beforePlaybook?.[key]),
      after: summarizeValue(afterPlaybook?.[key]),
    });
  }
  for (const file of templateChanges) {
    diffs.push({
      key: file,
      field: file,
      part: 'template',
      partLabel: PLAYBOOK_PARTS.template.label,
      owners: PLAYBOOK_PARTS.template.owners,
      joint: true,
      label: `Template ${file}`,
      before: 'Previous text',
      after: 'Updated text',
    });
  }
  return diffs;
}

function stripSecrets(value) {
  if (Array.isArray(value)) return value.map(stripSecrets);
  if (isObject(value)) {
    return Object.fromEntries(
      Object.entries(value)
        .filter(([k]) => !PRIVATE_KEY_RE.test(k) && !['repo', 'dir', 'checks', 'routing', 'identities', 'accounts', 'invites', 'seats', 'tokens', 'credentials'].includes(k))
        .map(([k, v]) => [k, stripSecrets(v)]),
    );
  }
  return value;
}

/** Creates a portable versioned playbook bundle excluding accounts, identities, file roots, commands, and tokens. */
export function createPortableBundle(settings = {}, { templateText = null, kitRefs = [], exportedAt = new Date().toISOString() } = {}) {
  const playbook = stripSecrets(structuredClone(settings.playbook ?? {}));
  const templateName = playbook.template ?? 'gwt';
  const templates = !R.BUILT_IN_TEMPLATES.includes(templateName) && typeof templateText === 'string'
    ? [{ path: templateName, text: templateText }]
    : [];
  const scale = settings.playbook?.scale ?? settings.scale ?? null;
  const safeKits = (Array.isArray(kitRefs) ? kitRefs : [])
    .filter((k) => k && isNonEmpty(k.id))
    .map((k) => ({ kind: k.kind ?? 'components', id: k.id, ...(k.digest ? { digest: k.digest } : {}) }));

  return {
    v: BUNDLE_SCHEMA_VERSION,
    kind: 'playout-playbook-bundle',
    name: typeof settings.name === 'string' ? settings.name : 'Playbook',
    exportedAt,
    unit: settings.unit ?? 'days',
    ...(scale ? { scale: stripSecrets(structuredClone(scale)) } : {}),
    playbook,
    templates,
    kitRefs: safeKits,
  };
}

/** Validates an imported portable bundle and flags missing kit or custom role bindings. */
export function validatePortableBundle(bundle, { knownKits = [], assignedRoles = {} } = {}) {
  const errors = [];
  if (!isObject(bundle)) return { ok: false, errors: [{ path: '', msg: 'Bundle must be a JSON object.' }], missingBindings: { kits: [], roles: [] } };
  if (bundle.v !== BUNDLE_SCHEMA_VERSION) errors.push({ path: 'v', msg: `Unsupported bundle version "${bundle.v}". Expected ${BUNDLE_SCHEMA_VERSION}.` });
  if (bundle.kind && bundle.kind !== 'playout-playbook-bundle') errors.push({ path: 'kind', msg: 'Not a Playout playbook bundle.' });
  for (const forbidden of ['repo', 'checks', 'routing', 'accounts', 'identities', 'tokens', 'credentials', 'commands']) {
    if (bundle[forbidden] !== undefined) {
      errors.push({ path: forbidden, msg: `Portable bundles cannot contain "${forbidden}".` });
    }
  }
  const pbCheck = validatePlaybook(bundle.playbook);
  errors.push(...pbCheck.errors);

  if (bundle.templates !== undefined) {
    if (!Array.isArray(bundle.templates) || bundle.templates.length > 5) {
      errors.push({ path: 'templates', msg: 'Bundle templates must be a list of up to 5 templates.' });
    } else {
      bundle.templates.forEach((tpl, i) => {
        if (!isObject(tpl) || !/^templates\/[A-Za-z0-9][A-Za-z0-9._-]*\.md$/.test(tpl.path ?? '') || !isNonEmpty(tpl.text)) {
          errors.push({ path: `templates[${i}]`, msg: 'Each template needs a valid templates/<name>.md path and non-empty text.' });
        }
      });
    }
  }

  // Missing kit references and custom role bindings
  const knownKitSet = new Set(knownKits.map((k) => (typeof k === 'string' ? k : `${k.kind ?? 'components'}:${k.id}`)));
  const missingKits = [];
  for (const ref of bundle.kitRefs ?? []) {
    const key = `${ref.kind ?? 'components'}:${ref.id}`;
    if (knownKitSet.size && !knownKitSet.has(key) && !knownKitSet.has(ref.id)) {
      missingKits.push({ kind: ref.kind ?? 'components', id: ref.id, digest: ref.digest ?? null });
    }
  }

  const extraRoles = new Set();
  for (const r of bundle.playbook?.backers ?? []) if (r !== 'product' && r !== 'engineering') extraRoles.add(r);
  for (const rule of bundle.playbook?.backingRules ?? []) {
    for (const r of rule?.roles ?? []) if (r !== 'product' && r !== 'engineering') extraRoles.add(r);
  }
  const missingRoles = [...extraRoles].filter((role) => !(assignedRoles?.[role]?.length > 0));

  return {
    ok: errors.length === 0,
    errors,
    missingBindings: { kits: missingKits, roles: missingRoles },
  };
}

// ---------- pure playbook trial simulator ----------

function simpleLineDiff(beforeText, afterText) {
  const a = String(beforeText ?? '').replace(/\r\n/g, '\n').split('\n');
  const b = String(afterText ?? '').replace(/\r\n/g, '\n').split('\n');
  const out = [];
  const max = Math.max(a.length, b.length);
  for (let i = 0; i < max; i++) {
    if (a[i] === b[i]) {
      if (a[i] !== undefined) out.push({ t: ' ', text: a[i] });
    } else {
      if (a[i] !== undefined) out.push({ t: '-', text: a[i] });
      if (b[i] !== undefined) out.push({ t: '+', text: b[i] });
    }
  }
  return out;
}

/**
 * Evaluates a single feature record (released snapshot or draft) twice:
 * once under `savedSettings`, once under `proposedSettings`, bypassing frozen policy ONLY inside this pure simulator.
 * Never mutates inputs.
 */
export function simulatePlaybookOnRecord(record, savedSettings, proposedSettings, opts = {}) {
  const simOpts = { ignoreFrozenPolicy: true };

  const evaluate = (settings) => {
    const ready = [
      ...R.readyCheck(record, settings, simOpts),
      // Include playbook checks explicitly if not already registered in R.readyCheck
    ];
    const hasPlaybookChecks = ready.some((l) => l.id?.startsWith('playbook-'));
    const fullReady = hasPlaybookChecks ? ready : [...ready, ...playbookReadyChecks(record, settings, simOpts)];
    const steps = effectiveStepsAdapter(record, settings, R.effectiveSteps(record, settings, simOpts), simOpts);
    const totals = R.totalsWithScale(record, settings, simOpts);
    let spec = '';
    try {
      spec = renderSpec(record, settings, simOpts);
    } catch (error) {
      spec = `Spec preview unavailable: ${error.message}`;
    }
    const mappedOrders = mapWorkOrders(record, settings, simOpts);
    const failing = fullReady.filter((l) => !l.pass);
    return {
      ready: fullReady,
      pass: failing.length === 0,
      failingCount: failing.length,
      steps,
      totals,
      spec,
      mappedOrders,
    };
  };

  const saved = evaluate(savedSettings);
  const proposed = evaluate(proposedSettings);

  const readyChanges = [];
  const allIds = [...new Set([...saved.ready.map((l) => l.id), ...proposed.ready.map((l) => l.id)])];
  for (const id of allIds) {
    const a = saved.ready.find((l) => l.id === id) ?? null;
    const b = proposed.ready.find((l) => l.id === id) ?? null;
    const changed = !a || !b || a.pass !== b.pass || (!b.pass && a.detail !== b.detail);
    if (changed) {
      readyChanges.push({
        id,
        label: b?.label ?? a?.label ?? id,
        beforePass: a ? a.pass : true,
        afterPass: b ? b.pass : true,
        beforeDetail: a?.detail ?? 'Not checked',
        afterDetail: b?.detail ?? 'Not checked',
        ...(b?.items ? { items: b.items } : {}),
      });
    }
  }

  const newlyFailing = readyChanges.filter((c) => c.beforePass && !c.afterPass);
  const newlyPassing = readyChanges.filter((c) => !c.beforePass && c.afterPass);
  const failures = proposed.ready
    .filter((l) => !l.pass)
    .flatMap((l) => {
      if (Array.isArray(l.items) && l.id === 'playbook-slots') {
        return l.items.map((item) => ({
          id: l.id,
          label: item.jumpLabel || `${item.scopeTitle} · ${item.label} missing`,
          detail: item.reason,
          jumpTo: { featureId: record.id, step: 'spec', slotId: item.slotId, scopeId: item.scopeId },
        }));
      }
      return [{
        id: l.id,
        label: l.label,
        detail: l.detail,
        jumpTo: { featureId: record.id, step: l.id === 'layout' ? 'layout' : l.id === 'facts' ? 'decide' : 'spec' },
      }];
    });

  return {
    featureId: record.id,
    title: record.title,
    released: Boolean(record.handoff),
    specVersion: record.handoff?.version ?? R.specVersion(record),
    saved,
    proposed,
    readyChanges,
    stepsChanged: !deepEqual(saved.steps, proposed.steps),
    specChanged: saved.spec !== proposed.spec,
    specDiff: saved.spec === proposed.spec ? [] : simpleLineDiff(saved.spec, proposed.spec),
    wouldFail: !proposed.pass,
    newlyFailing,
    newlyPassing,
    failures,
  };
}

/**
 * Simulates a proposed playbook across archived/released snapshots (and separately current drafts when none exist).
 * Used by both Settings -> Playbook trial AND Kits -> Rule preset trial.
 */
export function simulatePlaybookTrial(records, savedSettings, proposedSettings, { selectedId = null, knownKits = [], assignedRoles = {} } = {}) {
  const validation = validatePlaybook(proposedSettings?.playbook ?? {});
  const list = Array.isArray(records) ? records.filter((r) => r?.stage?.decisions) : [];
  const released = list.filter((r) => Boolean(r.handoff));
  const drafts = list.filter((r) => !r.handoff);

  const releasedResults = released.map((r) => simulatePlaybookOnRecord(r, savedSettings, proposedSettings));
  const draftResults = drafts.map((r) => simulatePlaybookOnRecord(r, savedSettings, proposedSettings));

  const pool = releasedResults.length ? releasedResults : draftResults;
  const selected = (selectedId && pool.find((x) => x.featureId === selectedId)) || pool[0] || null;
  const fieldDiff = diffPlaybooks(savedSettings?.playbook ?? {}, proposedSettings?.playbook ?? {});
  const bundleCheck = validatePortableBundle(
    createPortableBundle(proposedSettings, { templateText: proposedSettings?.templateText ?? null }),
    { knownKits, assignedRoles },
  );

  return {
    hasPastSlices: releasedResults.length > 0,
    noHistoricalTrial: releasedResults.length === 0,
    comparedCount: releasedResults.length,
    wouldFailCount: releasedResults.filter((r) => r.wouldFail).length,
    selectedId: selected?.featureId ?? null,
    selected,
    releasedResults,
    draftResults,
    validation,
    fieldDiff,
    missingBindings: bundleCheck.missingBindings,
  };
}

/** Helper to register core Playbook hooks in one call (used by Wave 4 integration and tests). */
export function registerPlaybookCore({ registerReadyCheck, registerPolicyAdapter, registerRenderExtension }) {
  registerPolicyAdapter('playbook', playbookPolicyAdapter);
  registerReadyCheck('playbook', playbookReadyChecks);
  registerRenderExtension('playbook', playbookRenderExtension());
}

export function unregisterPlaybookCore({ unregisterReadyCheck, unregisterPolicyAdapter, unregisterRenderExtension }) {
  unregisterPolicyAdapter('playbook');
  unregisterReadyCheck('playbook');
  unregisterRenderExtension('playbook');
}
