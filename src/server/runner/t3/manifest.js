// Ported from T3 Code (MIT) at pingdotgg/t3code 7b7ca65f9a. See THIRD_PARTY_NOTICES.md.
//   resolveProviderCatalog       ← apps/server/src/provider/ModelManifest.ts
//   resolveProviderCompatibility ← apps/server/src/provider/providerCompatibility.ts
// The bundled manifest only: Playout never fetches the newer one T3 Code reads from GitHub, so nothing leaves the machine.
import fs from 'node:fs';

import { satisfiesSemverRange } from './semver.js';

export const BUNDLED_MODEL_MANIFEST = JSON.parse(fs.readFileSync(new URL('./model-manifest.json', import.meta.url), 'utf8'));
/** The T3 Code release the manifest was taken from: its policies are gated on this version. */
export const T3_CODE_VERSION = '0.1.13';
const MODEL_NEW_BADGE_DURATION_MS = 7 * 24 * 60 * 60 * 1000;

const compilePattern = (pattern) => {
  try { return new RegExp(pattern, 'u'); } catch { return undefined; }
};

/**
 * The models T3 Code lists for a driver: [{ slug, name, shortName?, aliases?, badge?, status, capabilities }],
 * with the default chat model. Null when the manifest has no catalog for it or the catalog is inconsistent.
 */
export function resolveProviderCatalog(manifest, driverKind, nowMs = Date.now()) {
  const catalog = manifest.providers?.[driverKind];
  if (!catalog) return null;
  const seen = new Set();
  const models = [];
  for (const entry of catalog.models) {
    if (seen.has(entry.slug)) return null;
    seen.add(entry.slug);
    const profile = entry.profile ? catalog.profiles[entry.profile] : undefined;
    if (entry.profile && !profile) return null;
    const releasedAtMs = entry.releasedAt === undefined ? NaN : Date.parse(entry.releasedAt);
    const showNewBadge = entry.status === 'current' && nowMs >= releasedAtMs && nowMs - releasedAtMs < MODEL_NEW_BADGE_DURATION_MS;
    models.push({
      slug: entry.slug,
      name: entry.name,
      ...(entry.shortName ? { shortName: entry.shortName } : {}),
      ...(entry.subProvider ? { subProvider: entry.subProvider } : {}),
      ...(entry.aliases ? { aliases: entry.aliases } : {}),
      ...(showNewBadge ? { badge: 'new' } : {}),
      status: entry.status,
      capabilities: profile?.capabilities ?? null,
      adapter: entry.adapter,
      profileAdapter: profile?.adapter,
    });
  }
  if (catalog.defaults?.chat !== undefined && !seen.has(catalog.defaults.chat)) return null;
  return { models, defaultChatModel: catalog.defaults?.chat };
}

/** How T3 Code rates this version of a harness: { status, message, recommendedVersion, recommendedRange }, or undefined. */
export function resolveProviderCompatibility(policies, driver, version, t3CodeVersion = T3_CODE_VERSION) {
  const policy = policies?.find((entry) => entry.driver === driver && satisfiesSemverRange(t3CodeVersion, entry.t3CodeRange));
  if (!policy) return undefined;
  const unprefixed = version?.replace(/^v/, '');
  // Without a pattern, build hashes, revisions and prereleases stay unknown.
  const pattern = policy.versionPattern ? compilePattern(policy.versionPattern) : undefined;
  const stable = (pattern && unprefixed?.match(pattern)?.[1]) || unprefixed;
  const status = stable && /^\d+\.\d+\.\d+$/.test(stable)
    ? (policy.ranges.find((entry) => satisfiesSemverRange(stable, entry.range))?.status ?? 'unknown')
    : 'unknown';
  // T3 Code's sentences, with Playout in place of "this T3 Code release".
  const message = status === 'broken' ? 'This version is known not to work with the harness layer Playout uses.'
    : status === 'unsupported' ? 'This version is outside the range the harness layer supports.'
      : status === 'graceful' ? 'This version works with some limits.'
        : null;
  const recommendedVersion = policy.recommendedVersion ?? null;
  const recommendedRange = policy.recommendedRange ?? null;
  const recommendation = recommendedVersion ?? recommendedRange;
  return { status, message: message && recommendation ? `${message} Use ${recommendation}.` : message, recommendedVersion, recommendedRange };
}

/** The effort levels a model offers, from its "effort" option descriptor: [{ id, label, isDefault? }]. */
export function effortOptions(model) {
  const descriptor = model?.capabilities?.optionDescriptors?.find((d) => d.id === 'effort' && d.type === 'select');
  if (!descriptor) return null;
  // Values T3 Code injects into the prompt, or maps to an orchestration mode, are not effort levels a CLI flag takes.
  const injected = new Set(descriptor.promptInjectedValues ?? []);
  return descriptor.options.filter((o) => !injected.has(o.id) && o.id !== 'ultracode').map((o) => ({ id: o.id, label: o.label, ...(o.isDefault ? { isDefault: true } : {}) }));
}
