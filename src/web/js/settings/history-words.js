// Plain names for settings history entries and change captions. Pure: no DOM, no API.

const STAGE_NAMES = {
  default: 'default',
  ground: 'Ground',
  research: 'Research',
  facts: 'Facts',
  decisions: 'Decisions',
  layout: 'Layout',
  plan: 'Plan',
  build: 'Build',
  review: 'Review',
  fix: 'Fix after review',
  ask: 'Ask',
  draft: 'Draft',
  setup: 'Help with a setting',
  'component-kit': 'Component kit',
};

const EXACT_LABELS = {
  '/allowance': 'allowance',
  '/name': 'project name',
  '/repo': 'repository',
  '/folders': 'code folders',
  '/targets': 'platforms',
  '/kit': 'component kit',
  '/unit': 'size unit',
  '/research': 'research lookup',
  '/routing': 'agent routing',
  '/playbook': 'playbook',
  '/playbook/steps': 'steps',
  '/playbook/facts': 'facts to find',
  '/playbook/required_states': 'required states',
  '/playbook/signoff': 'required sign-offs',
  '/playbook/template': 'spec template',
  '/playbook/inflight': 'work in flight',
  '/playbook/acceptance': 'hand-off acceptance',
  '/playbook/backers': 'who backs a version',
  '/playbook/stop': 'stop and ask rules',
  '/playbook/words': 'team words',
  '/playbook/words/slice': 'word for a slice',
  '/playbook/words/work order': 'word for a work order',
  '/checks': 'check commands',
  '/checks/build': 'build command',
  '/checks/test': 'test command',
  '/checks/screens': 'screenshot command',
  '/checks/allow': 'allowed commands',
  '/private': 'private setting',
};

const decode = (segment) => segment.replaceAll('~1', '/').replaceAll('~0', '~');
const segments = (pointer) => (pointer ? pointer.slice(1).split('/').map(decode) : []);
const humanize = (word) => word.replaceAll(/[-_]+/g, ' ').trim();
const titleize = (word) => {
  const plain = humanize(word);
  return plain ? plain[0].toUpperCase() + plain.slice(1) : '';
};

const stageName = (id) => STAGE_NAMES[id] ?? titleize(id);

function routingLabel(parts) {
  const [, stage, field] = parts;
  if (!stage) return 'agent routing';
  if (stage === 'build' && field === 'mode') return 'how build runs';
  if (stage === 'build' && field === 'group') return 'build batch size';
  if (stage === 'decisions' && field === 'split') return 'Decisions wireframe pass';
  const name = stageName(stage);
  if (!field || field === 'provider') return `${name} agent`;
  if (field === 'model') return `${name} model`;
  if (field === 'effort') return `${name} effort`;
  if (field === 'repair') return `${name} repair mode`;
  return `${name} ${humanize(field)}`;
}

/** Plain name for one settings change, used in entry titles and detail captions. */
export function changeLabel(change) {
  if (!change?.path) return change?.file ?? 'settings';
  if (EXACT_LABELS[change.path]) return EXACT_LABELS[change.path];
  const parts = segments(change.path);
  if (parts[0] === 'routing') return routingLabel(parts);
  if (parts[0] === 'playbook' && parts[1] === 'words' && parts[2]) return `word for ${humanize(parts[2])}`;
  if (parts[0] === 'checks' && parts[1]) return `${humanize(parts[1])} command`;
  if (parts.at(-1) === 'private') return 'private setting';
  return parts.map(humanize).filter(Boolean).join(' ');
}

const ROUTE_CORE = new Set(['provider', 'model', 'effort']);

/**
 * Collapses multiple agent fields on the same routing stage (for example provider, model and effort)
 * into one stage label while keeping distinct labels in order.
 */
function summaryLabels(changes) {
  const stageCounts = new Map();
  for (const change of changes) {
    const parts = segments(change.path);
    if (parts[0] === 'routing' && parts[1] && (!parts[2] || ROUTE_CORE.has(parts[2]))) {
      stageCounts.set(parts[1], (stageCounts.get(parts[1]) ?? 0) + 1);
    }
  }
  const seen = new Set();
  const out = [];
  for (const change of changes) {
    const parts = segments(change.path);
    const collapse = parts[0] === 'routing' && parts[1] && (!parts[2] || ROUTE_CORE.has(parts[2])) && stageCounts.get(parts[1]) > 1;
    const text = collapse ? `${stageName(parts[1])} agent` : changeLabel(change);
    if (!seen.has(text)) {
      seen.add(text);
      out.push(text);
    }
  }
  return out;
}

const joinList = (items) => {
  if (items.length <= 1) return items[0] ?? '';
  if (items.length === 2) return `${items[0]} and ${items[1]}`;
  return `${items.slice(0, -1).join(', ')} and ${items.at(-1)}`;
};

const amount = (value) => (value?.n == null ? 'Unset' : `${value.n} ${value.unit}`);

/** Entry title for one settings history event. */
export function eventSummary(event) {
  if (event.op === 'kit-approve') return `Approved ${event.kit}`;
  if (event.op === 'kit-changes') return `Requested changes to ${event.kit}`;
  const delta = event.changes.find((change) => change.path === '/allowance');
  if (event.via === 'default') return 'Started with the default allowance';
  if (event.via === 'external') return 'Detected an external edit';
  if (event.via === 'review' && delta?.before?.n === delta?.after?.n) return `Reviewed and kept ${amount(delta.after)}`;
  if (event.changes.length === 1 && delta) {
    if (delta.before?.n === delta.after?.n && delta.before?.unit === delta.after?.unit) return `Updated the basis for ${amount(delta.after)}`;
    if (delta.before?.unit === delta.after?.unit && Number.isFinite(delta.before?.n) && Number.isFinite(delta.after?.n)) {
      return `${delta.before.n < delta.after.n ? 'Raised' : 'Lowered'} the allowance to ${amount(delta.after)}`;
    }
    return `Changed the allowance to ${amount(delta.after)}`;
  }
  const files = [...new Set(event.changes.map((change) => change.file))];
  if (files.length > 1) return `Changed ${joinList(files)}`;
  return `Changed ${joinList(summaryLabels(event.changes))}`;
}
