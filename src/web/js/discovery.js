import { agentRoute, canReadCode, DISCOVERY_STAGES, discoveryChoices, discoveryOf, MAX_DISCOVERY_WORKERS } from '/core/discovery.js';
import { agentPicker, agentWords } from './assist/agent.js';
import { formPicker } from './controls.js';
import { routingFor } from './state.js';
import { h } from './ui.js';

export const discoveryLabel = (stage) => ({ ground: 'Code exploration', research: 'Research', facts: 'Find the facts' })[stage];

export function discoveryRoutes(record, settings, stage, hasCode) {
  const base = routingFor(settings, stage);
  const chosen = discoveryOf(record?.brief?.discovery, stage, { hasCode, stageOverride: settings?.routing?.[stage] });
  return chosen.length ? chosen.map((worker) => agentRoute(base, worker)) : [base];
}

export function discoveryBlock(record, settings, providers, stages, hasCode) {
  if (!providers) return null;
  const ready = new Set(providers.filter(({ available }) => available).map(({ id }) => id));
  return stages.find((stage) => !discoveryRoutes(record, settings, stage, hasCode)
    .some(({ provider }) => ready.has(provider) && (stage !== 'ground' || !hasCode || canReadCode(provider)))) ?? null;
}

export function discoveryDescription(record, settings, providers, canExplore) {
  return h('dl.discovery-summary', DISCOVERY_STAGES.map((stage) => [
    h('dt', discoveryLabel(stage)),
    h('dd', stage === 'ground' && !canExplore
      ? 'Available with a code folder'
      : discoveryRoutes(record, settings, stage, canExplore).map((worker) => agentWords(worker, providers)).join(' + ')),
  ]));
}

export function discoveryControls({ providers, settings, canExplore, initial }) {
  const draft = Object.fromEntries(DISCOVERY_STAGES.map((stage) => [stage, [...(initial?.[stage] ?? [null])]]));
  const groups = DISCOVERY_STAGES.map((stage) => {
    const label = discoveryLabel(stage);
    const expl = stage === 'ground' ? 'Reads existing screens, layouts and code.' : 'Looks for comparable behavior and evidence.';
    if (stage === 'ground' && !canExplore) {
      return h('div.discovery-group', h('h4', label), h('small', 'Available with a code folder.'));
    }
    let count = draft[stage].length;
    const rows = h('div.discovery-workers');
    const draw = () => {
      rows.replaceChildren(...Array.from({ length: count }, (_, i) => h('div.discovery-worker',
        count > 1 ? h('span', `Agent ${i + 1}`) : null,
        agentPicker({
          key: `discovery-${stage}-${i}`, label: `${label} agent ${i + 1}`,
          providers: stage === 'ground' ? providers?.filter(({ id }) => canReadCode(id)) : providers,
          value: draft[stage][i] ?? null,
          inherit: { label: 'Project default', hint: agentWords(routingFor(settings, stage), providers) },
          onPick: (chosen) => { draft[stage][i] = chosen; },
        }))));
    };
    const scale = Array.from({ length: MAX_DISCOVERY_WORKERS }, (_, i) => ({ id: String(i + 1), name: i ? `${i + 1} agents` : '1 agent' }));
    const picker = formPicker(`discovery-count-${stage}`, `${label} agent count`, scale, String(count), (value) => {
      count = Number(value);
      draft[stage] = Array.from({ length: count }, (_, i) => draft[stage][i] ?? null);
      draw();
    });
    draw();
    return h('div.discovery-group', h('div.discovery-title', h('div', h('h4', label), h('small', expl)), picker), rows);
  });
  const el = h('div.discovery-controls', ...groups,
    h('small.discovery-hint', 'When more than one agent works on a stage, the first to return a valid report in the listed order combines their findings.'));
  return {
    el,
    read: () => discoveryChoices({ ...draft, ...(!canExplore ? { ground: undefined } : {}) }),
  };
}
