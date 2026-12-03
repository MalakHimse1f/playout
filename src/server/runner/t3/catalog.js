// What the agent picker shows for one harness: T3 Code's model catalog and version rating, joined with what
// Playout's own adapters already accept. Pure: nothing is run or fetched here.
import { driverOf } from './drivers.js';
import { BUNDLED_MODEL_MANIFEST, effortOptions, resolveProviderCatalog, resolveProviderCompatibility } from './manifest.js';

const LEVEL = { low: 'Low', medium: 'Medium', high: 'High', xhigh: 'Extra high', max: 'Max', minimal: 'Minimal', none: 'None' };
// Claude Code takes these short names for the newest model of each family.
const CLAUDE_ALIAS = { haiku: 'Haiku, newest', sonnet: 'Sonnet, newest', opus: 'Opus, newest', fable: 'Fable, newest' };

/**
 * `own` is { models, efforts } as Playout's adapter accepts them. Returns { name, driver, models, efforts,
 * modelInfo: [{ slug, name, status, badge?, efforts: [{ id, label, isDefault? }], isDefault? }], defaultModel }.
 */
export function harnessCatalog(playoutId, own = {}, nowMs = Date.now()) {
  const driver = driverOf(playoutId);
  const resolved = driver ? resolveProviderCatalog(BUNDLED_MODEL_MANIFEST, driver.kind, nowMs) : null;
  const ownEfforts = (own.efforts ?? []).map((id) => ({ id, label: LEVEL[id] ?? id }));
  const info = [];
  const seen = new Set();
  const add = (row) => { if (!seen.has(row.slug)) { seen.add(row.slug); info.push(row); } };
  for (const m of resolved?.models ?? []) {
    const efforts = effortOptions(m);
    add({
      slug: m.slug, name: m.name, status: m.status, ...(m.badge ? { badge: m.badge } : {}),
      // A model with no effort option of its own takes what the adapter accepts.
      efforts: efforts ?? ownEfforts,
      ...(m.slug === resolved.defaultChatModel ? { isDefault: true } : {}),
    });
  }
  for (const slug of own.models ?? []) {
    add({ slug, name: CLAUDE_ALIAS[slug] ?? slug, status: playoutId === 'claude' && CLAUDE_ALIAS[slug] ? 'alias' : 'current', efforts: ownEfforts });
  }
  // A model in the manifest that the adapter cannot pass on would fail at once: current ones only, the adapter's first.
  const models = info.map((m) => m.slug);
  const efforts = [...new Set([...(own.efforts ?? []), ...info.flatMap((m) => m.efforts.map((e) => e.id))])];
  return {
    name: driver?.name ?? null,
    driver: driver?.kind ?? null,
    protocol: driver?.protocol ?? 'acp',
    models,
    efforts,
    modelInfo: info,
    defaultModel: resolved?.defaultChatModel ?? driver?.defaultModel ?? null,
    quickModel: driver?.quickModel ?? null,
  };
}

/** T3 Code's rating of an installed version, or null when it has none for this harness. */
export function harnessCompatibility(playoutId, version) {
  const driver = driverOf(playoutId);
  if (!driver || !version) return null;
  return resolveProviderCompatibility(BUNDLED_MODEL_MANIFEST.compatibility, driver.kind, version) ?? null;
}
