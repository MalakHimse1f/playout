import { agentRoute, canBrowse, canReadCode, DISCOVERY_STAGES, discoveryChoices, discoveryOf, MAX_DISCOVERY_WORKERS, stageRoute } from '/core/discovery.js';
import { conceptOf } from '/core/concept.js';
import { agentPicker, agentWords } from './assist/agent.js';
import { formPicker } from './controls.js';
import { h } from './ui.js';

export const discoveryLabel = (stage) => ({ ground: 'Code exploration', research: 'Research', facts: 'Find the facts' })[stage];

export function discoveryRoutes(record, settings, stage, hasCode) {
  const base = stageRoute(settings?.routing, stage);
  if (!base.provider) return [base];
  const chosen = discoveryOf(record?.brief?.discovery, stage, { hasCode, stageOverride: settings?.routing?.[stage] });
  return chosen.length ? chosen.map((worker) => agentRoute(base, worker)) : [base];
}

export function discoveryBlock(record, settings, providers, stages, hasCode) {
  if (!providers) return null;
  const ready = new Set(providers.filter(({ available }) => available).map(({ id }) => id));
  return stages.find((stage) => !discoveryRoutes(record, settings, stage, hasCode)
    .some(({ provider }) => ready.has(provider) && (stage !== 'ground' || !hasCode || canReadCode(provider)))) ?? null;
}

export function discoveryDescription(record, settings, providers, canExplore, stages) {
  const available = providers && new Set(providers.filter(({ available }) => available).map(({ id }) => id));
  const web = conceptOf(record)?.market ?? (settings?.research === 'web');
  return h('div.discovery-plan',
    h('h4', 'Next run'),
    h('dl.discovery-summary', stages.map((stage) => [
      h('dt', stage === 'ground' && !canExplore ? 'Brief preparation' : discoveryLabel(stage)),
      h('dd', discoveryRoutes(record, settings, stage, canExplore).map((worker) => {
        const access = stage === 'ground' ? (canExplore ? 'Read source files' : 'Brief and project notes')
          : stage === 'research' ? (web && canBrowse(worker.provider) ? 'Web search' : 'From memory') : 'Find facts for confirmation';
        const status = !worker.provider ? 'Set a default agent'
          : available && !available.has(worker.provider) ? 'Agent is unavailable'
          : stage === 'ground' && canExplore && !canReadCode(worker.provider) ? 'Needs source-reading support'
          : access;
        return h('div.discovery-route', agentWords(worker, providers), h('small', status));
      })),
    ])));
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
          inherit: { label: 'Project default', hint: agentWords(stageRoute(settings?.routing, stage), providers) },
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
    h('small.discovery-hint', 'When reports arrive, the first agent in the list with a valid report combines the evidence.'));
  return {
    el,
    read: () => discoveryChoices({ ...draft, ...(!canExplore ? { ground: undefined } : {}) }),
  };
}
