// Read-only repository profile collector, portable scan envelope builder, and coalescing freshness monitor.
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

import {
  ENVELOPE_KIND,
  PROFILE_SCHEMA_VERSION,
  normalizeCatalogEntry,
  normalizeProfile,
  slugId,
  validatePortableEnvelope,
} from '../core/profile.js';
import { resolveKit, resolvedCatalog } from './component-kits.js';
import { foldersFound, readText, repoFiles } from './store.js';

const MAX_READ_BYTES = 128 * 1024;
const MAX_SOURCE_SCAN_FILES = 300;
const MANIFEST_NAMES = new Set([
  'package.json',
  'package-lock.json',
  'pnpm-lock.yaml',
  'yarn.lock',
  'Package.swift',
  'Package.resolved',
  'project.yml',
  'Podfile',
  'build.gradle',
  'build.gradle.kts',
  'pubspec.yaml',
  'Cargo.toml',
  'pyproject.toml',
  'tsconfig.json',
]);
const RULE_FILES = ['AGENTS.md', 'CLAUDE.md', 'README.md', '.playout/PROJECT.md', '.playout/AGENTS.md'];
const TOKEN_FILE_RE = /(?:tokens?\.(?:json|css|scss)|design[-_]?tokens?\.(?:json|css|scss)|theme\.(?:json|css))$/i;
const STORY_FILE_RE = /\.stories\.(?:js|jsx|ts|tsx|mdx)$/i;
const ADR_FILE_RE = /(?:^|\/)(?:docs\/)?(?:adr|adrs|decisions)\/[^/]+\.md$/i;
const SOURCE_CODE_RE = /\.(?:swift|kt|java|jsx|tsx|js|mjs|ts|vue|svelte|dart|cs|xaml)$/i;

function safeReadBounded(file, maxBytes = MAX_READ_BYTES) {
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > maxBytes) return null;
    return fs.readFileSync(file, 'utf8').replace(/^\uFEFF/, '');
  } catch {
    return null;
  }
}

/**
 * Reads git HEAD commit and dirty/untracked files without spawning a shell.
 * A dirty or unversioned file cannot earn a commit citation.
 */
export function inspectGitState(repoDir) {
  if (!repoDir || !fs.existsSync(repoDir)) {
    return { isGit: false, commit: null, dirtyFiles: new Set(), untrackedFiles: new Set(), dirty: false };
  }
  try {
    const commit = execFileSync('git', ['rev-parse', 'HEAD'], {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    }).trim();
    const status = execFileSync('git', ['status', '--porcelain', '-uall'], {
      cwd: repoDir,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      timeout: 5000,
    });
    const dirtyFiles = new Set();
    const untrackedFiles = new Set();
    for (const line of status.split(/\r?\n/)) {
      if (!line.trim()) continue;
      const code = line.slice(0, 2);
      const rawPath = line.slice(3).trim();
      const rel = (rawPath.includes(' -> ') ? rawPath.split(' -> ').at(-1) : rawPath)
        .replace(/^"|"$/g, '')
        .replaceAll('\\', '/');
      if (code === '??') untrackedFiles.add(rel);
      else dirtyFiles.add(rel);
    }
    return {
      isGit: true,
      commit: /^[a-f0-9]{7,40}$/i.test(commit) ? commit : null,
      dirtyFiles,
      untrackedFiles,
      dirty: dirtyFiles.size > 0 || untrackedFiles.size > 0,
    };
  } catch {
    return { isGit: false, commit: null, dirtyFiles: new Set(), untrackedFiles: new Set(), dirty: false };
  }
}

function readEvidenceFor(git, repoName, relFile, date) {
  const cleanRel = String(relFile).replaceAll('\\', '/').replace(/^\.\//, '');
  const dirty = git.dirtyFiles.has(cleanRel);
  const unversioned = !git.isGit || !git.commit || git.untrackedFiles.has(cleanRel);
  // A dirty or unversioned file cannot earn a commit citation.
  return {
    kind: 'read',
    repo: repoName,
    file: cleanRel,
    commit: dirty || unversioned ? null : git.commit,
    date,
    ...(dirty ? { dirty: true } : {}),
    ...(unversioned ? { unversioned: true } : {}),
  };
}

function extractPackageJsonSignals(text, ev, stack, designSystemRef) {
  let pkg;
  try { pkg = JSON.parse(text); } catch { return; }
  const deps = { ...(pkg.dependencies ?? {}), ...(pkg.devDependencies ?? {}) };
  const has = (name) => Object.hasOwn(deps, name);
  const ver = (name) => deps[name];

  const uiFrameworks = [
    ['react-native', 'React Native'],
    ['react', 'React'],
    ['vue', 'Vue'],
    ['svelte', 'Svelte'],
    ['next', 'Next.js'],
    ['expo', 'Expo'],
    ['electron', 'Electron'],
  ].filter(([k]) => has(k)).map(([k, label]) => `${label} ${ver(k)}`.trim());

  if (uiFrameworks.length) {
    stack.push({
      id: 'ui-framework-web',
      key: 'UI framework',
      value: uiFrameworks.join(', '),
      category: 'framework',
      framework: uiFrameworks[0],
      evidence: ev,
    });
  }

  const navLibs = ['@react-navigation/native', 'react-router-dom', 'react-router', 'expo-router', '@tanstack/react-router', 'vue-router']
    .filter(has).map((k) => `${k} ${ver(k)}`);
  if (navLibs.length) {
    stack.push({ id: 'lib-navigation', key: 'Navigation library', value: navLibs.join(', '), category: 'ui-library', evidence: ev });
  }

  const chartLibs = ['recharts', 'chart.js', 'd3', 'victory-native', 'echarts', '@visx/visx']
    .filter(has).map((k) => `${k} ${ver(k)}`);
  if (chartLibs.length) {
    stack.push({ id: 'lib-charts', key: 'Chart library', value: chartLibs.join(', '), category: 'ui-library', evidence: ev });
  }

  const formLibs = ['react-hook-form', 'formik', 'zod', '@tanstack/react-form']
    .filter(has).map((k) => `${k} ${ver(k)}`);
  if (formLibs.length) {
    stack.push({ id: 'lib-forms', key: 'Form library', value: formLibs.join(', '), category: 'ui-library', evidence: ev });
  }

  const analyticsLibs = ['posthog-js', 'mixpanel-browser', '@amplitude/analytics-browser', '@segment/analytics-next', 'firebase']
    .filter(has).map((k) => `${k} ${ver(k)}`);
  if (analyticsLibs.length) {
    stack.push({ id: 'lib-analytics', key: 'Analytics', value: analyticsLibs.join(', '), category: 'analytics', evidence: ev });
  }

  const flagLibs = ['launchdarkly-js-client-sdk', '@statsig/js-client', '@growthbook/growthbook', 'flagsmith']
    .filter(has).map((k) => `${k} ${ver(k)}`);
  if (flagLibs.length) {
    stack.push({ id: 'lib-flags', key: 'Feature flags', value: flagLibs.join(', '), category: 'flags', evidence: ev });
  }

  const dsLib = Object.keys(deps).find((k) => /(?:design-system|ui-kit|@radix-ui\/themes|@mui\/material|@chakra-ui\/react|tamagui)/i.test(k));
  if (dsLib && !designSystemRef.found) {
    designSystemRef.found = {
      name: dsLib,
      package: `${dsLib}@${ver(dsLib)}`,
      tokens: 'unknown',
      docs: 'unknown',
      evidence: ev,
    };
  }
}

function extractSwiftSignals(text, ev, stack, designSystemRef) {
  const ios = /\.iOS\(\s*\.v(\d+(?:_\d+)?)\s*\)|deploymentTarget:\s*\n?\s*iOS:\s*"?([\d.]+)"?|IPHONEOS_DEPLOYMENT_TARGET\s*[:=]\s*"?([\d.]+)"?/i.exec(text);
  const mac = /\.macOS\(\s*\.v(\d+(?:_\d+)?)\s*\)|macOS:\s*"?([\d.]+)"?/i.exec(text);
  if (ios) {
    const version = (ios[1] || ios[2] || ios[3]).replaceAll('_', '.');
    stack.push({
      id: 'platform-ios',
      key: 'iOS',
      value: `iOS ${version}+ · SwiftUI`,
      category: 'platform',
      platform: 'iOS',
      minOS: `iOS ${version}`,
      framework: 'SwiftUI',
      evidence: ev,
    });
  }
  if (mac) {
    const version = (mac[1] || mac[2]).replaceAll('_', '.');
    stack.push({
      id: 'platform-macos',
      key: 'macOS',
      value: `macOS ${version}+`,
      category: 'platform',
      platform: 'macOS',
      minOS: `macOS ${version}`,
      evidence: ev,
    });
  }
  const pkgMatch = /name:\s*"([^"]*(?:UI|DesignSystem|Kit)[^"]*)"/i.exec(text);
  if (pkgMatch && !designSystemRef.found) {
    designSystemRef.found = {
      name: pkgMatch[1],
      package: pkgMatch[1],
      tokens: 'unknown',
      docs: 'unknown',
      evidence: ev,
    };
  }
}

function extractGradleSignals(text, ev, stack) {
  const minSdk = /minSdk(?:Version)?\s*=?\s*(\d+)/.exec(text);
  const compose = /compose\s*=\s*true|androidx\.compose/i.test(text);
  if (minSdk || compose) {
    stack.push({
      id: 'platform-android',
      key: 'Android',
      value: [minSdk ? `Android API ${minSdk[1]}+` : 'Android', compose ? 'Jetpack Compose' : 'Android Views'].join(' · '),
      category: 'platform',
      platform: 'Android',
      ...(minSdk ? { minOS: `Android API ${minSdk[1]}` } : {}),
      framework: compose ? 'Jetpack Compose' : 'Android Views',
      evidence: ev,
    });
  }
}

function extractRuleConventions(text, ev, conventions, riskAreas) {
  const lines = text.split(/\r?\n/);
  let inAcceptedAdr = false;
  if (/^status:\s*accepted\b/im.test(text) || /##\s*status[\s\r\n]+accepted\b/im.test(text)) {
    inAcceptedAdr = true;
  }
  if (inAcceptedAdr) {
    const title = /^#\s+(.+)$/m.exec(text)?.[1]?.trim();
    if (title) {
      conventions.push({
        id: slugId(`adr-${title}`, 'adr-rule'),
        text: `Accepted record: ${title}`,
        evidence: ev,
      });
    }
    return;
  }
  for (const rawLine of lines) {
    const bullet = /^\s*[-*]\s+(.{8,200})$/.exec(rawLine);
    if (!bullet) continue;
    const line = bullet[1].replace(/\s+/g, ' ').trim();
    if (/sign-?off|privacy|security|billing|data model|architecture/i.test(line)) {
      riskAreas.push({
        id: slugId(line, 'risk'),
        area: line.slice(0, 120),
        owner: 'unknown',
        evidence: ev,
      });
    } else if (/never|always|must|convention|empty state|confirm|delete|accessibility|dynamic type|wcag/i.test(line)) {
      if (conventions.length < 12) {
        conventions.push({
          id: slugId(line, 'conv'),
          text: line.slice(0, 180),
          evidence: ev,
        });
      }
    }
  }
}

function extractCustomComponentsFromSource(relFile, text, ev, foundComponents) {
  // SwiftUI View structs (e.g. struct WeeklyChart: View)
  for (const m of text.matchAll(/\bstruct\s+([A-Z][A-Za-z0-9_]{2,48})\s*:\s*View\b/g)) {
    const name = m[1];
    if (/Preview|App$|Scene$/.test(name)) continue;
    if (!foundComponents.has(name)) {
      foundComponents.set(name, {
        name,
        file: relFile,
        platform: 'ios',
        kind: /DesignSystem|UIKit|Tokens|Components\//i.test(relFile) ? 'design-system' : 'custom',
        hasPreview: /#Preview|PreviewProvider/.test(text),
        evidence: ev,
      });
    }
  }
  // React/TSX/JSX exported components (e.g. export function WeeklyChart / export const WeeklyChart =)
  for (const m of text.matchAll(/\bexport\s+(?:default\s+)?(?:function|const)\s+([A-Z][A-Za-z0-9_]{2,48})\b/g)) {
    const name = m[1];
    if (!foundComponents.has(name)) {
      foundComponents.set(name, {
        name,
        file: relFile,
        platform: 'web',
        kind: /design-system|components\/ui|kit/i.test(relFile) ? 'design-system' : 'custom',
        hasPreview: STORY_FILE_RE.test(relFile),
        evidence: ev,
      });
    }
  }
  // Jetpack Compose @Composable fun WeeklyChart
  for (const m of text.matchAll(/@Composable[\s\r\n]+(?:public\s+|internal\s+)?fun\s+([A-Z][A-Za-z0-9_]{2,48})\b/g)) {
    const name = m[1];
    if (/Preview$/.test(name)) continue;
    if (!foundComponents.has(name)) {
      foundComponents.set(name, {
        name,
        file: relFile,
        platform: 'android',
        kind: /designsystem|components/i.test(relFile) ? 'design-system' : 'custom',
        hasPreview: /@Preview\b/.test(text),
        evidence: ev,
      });
    }
  }
}

function inferNodeForComponent(name) {
  const lower = name.toLowerCase();
  if (/chart|graph|sparkline|bar/.test(lower)) return 'chart';
  if (/button|cta/.test(lower)) return 'button';
  if (/sheet|drawer|modal/.test(lower)) return 'sheet';
  if (/tab/.test(lower)) return 'tabs';
  if (/nav|header|topbar/.test(lower)) return 'nav';
  if (/card|tile|panel/.test(lower)) return 'card';
  if (/row|item|cell/.test(lower)) return 'row';
  if (/list|feed/.test(lower)) return 'list';
  if (/field|input|search/.test(lower)) return 'field';
  if (/toggle|switch/.test(lower)) return 'toggle';
  if (/chip|pill|tag/.test(lower)) return 'chips';
  if (/empty|placeholder/.test(lower)) return 'empty';
  if (/banner|notice|toast/.test(lower)) return 'banner';
  if (/stat|metric|kpi/.test(lower)) return 'stat';
  if (/ring|gauge/.test(lower)) return 'ring';
  if (/progress/.test(lower)) return 'progress';
  return 'custom';
}

/**
 * Deterministic read-only collector for a connected repository (used by both the server scan job
 * and the `playout profile scan` CLI). Never runs repo commands and never stores source bodies or absolute paths.
 */
export function collectRepositoryProfile(project, { now = new Date(), by = 'Playout', parentDigest = null, onEvent } = {}) {
  const dateIso = now instanceof Date ? now.toISOString() : String(now);
  const day = dateIso.slice(0, 10);
  // Every code folder there is. With several, each is cited by its label and its files read as "<label>/<path>".
  const found = foldersFound(project);
  const many = found.length > 1;
  const roots = found.map((f) => ({ dir: f.dir, name: many ? f.label : path.basename(f.dir), prefix: many ? `${f.label}/` : '', git: inspectGitState(f.dir) }));
  const repoName = roots.length ? roots.map((r) => r.name).join(', ') : (project.name || 'project');
  const git = roots.length === 1 ? roots[0].git : { isGit: false, commit: null, dirtyFiles: new Set(), untrackedFiles: new Set(), dirty: roots.some((r) => r.git.dirty) };

  onEvent?.({ stage: 'profile-scan', text: `Reading manifests and rules in ${repoName}` });

  const stack = [];
  const conventions = [];
  const riskAreas = [];
  const designSystemRef = { found: null };
  const navigation = { pattern: 'unknown', places: [], evidence: { kind: 'assumed', basis: 'Standard platform navigation' } };
  const foundComponents = new Map();
  const sourceTexts = [];
  const filesRead = [];

  for (const root of roots) {
    const { dir: repoDir, name: rootName, prefix, git: rootGit } = root;
    const allFiles = [...repoFiles(repoDir)];

    // 1. Manifests and lock files
    for (const rel of allFiles) {
      const base = path.basename(rel);
      if (!MANIFEST_NAMES.has(base)) continue;
      const text = safeReadBounded(path.join(repoDir, rel));
      if (text === null) continue;
      filesRead.push(prefix + rel);
      const ev = readEvidenceFor(rootGit, rootName, rel, day);
      if (base === 'package.json') extractPackageJsonSignals(text, ev, stack, designSystemRef);
      else if (base === 'Package.swift' || base === 'project.yml') extractSwiftSignals(text, ev, stack, designSystemRef);
      else if (base === 'build.gradle' || base === 'build.gradle.kts') extractGradleSignals(text, ev, stack);
    }

    // 2. Agent rule files, READMEs, and accepted ADRs (filter out proposed/superseded ADRs)
    onEvent?.({ stage: 'profile-scan', text: 'Reading agent rules and accepted records' });
    const ruleCandidates = [
      ...RULE_FILES.filter((rel) => fs.existsSync(path.join(repoDir, rel))),
      ...allFiles.filter((rel) => ADR_FILE_RE.test(rel)),
    ];
    for (const rel of [...new Set(ruleCandidates)]) {
      const text = safeReadBounded(path.join(repoDir, rel));
      if (text === null) continue;
      if (ADR_FILE_RE.test(rel) && /(?:^|\n)status:\s*(?:proposed|superseded|deprecated|rejected)\b/i.test(text)) {
        continue;
      }
      filesRead.push(prefix + rel);
      const ev = readEvidenceFor(rootGit, rootName, rel, day);
      extractRuleConventions(text, ev, conventions, riskAreas);
    }

    // 3. Design system tokens and stories
    onEvent?.({ stage: 'profile-scan', text: 'Reading design tokens and component previews' });
    for (const rel of allFiles) {
      if (TOKEN_FILE_RE.test(rel)) {
        const text = safeReadBounded(path.join(repoDir, rel));
        if (text === null) continue;
        filesRead.push(prefix + rel);
        const ev = readEvidenceFor(rootGit, rootName, rel, day);
        const tokenCount = (text.match(/--[a-z0-9-]+\s*:|"[a-z0-9._-]+"\s*:/gi) ?? []).length;
        if (!designSystemRef.found) {
          designSystemRef.found = {
            name: `${project.name || repoName} design tokens`,
            package: 'unknown',
            tokens: `${prefix}${rel} (${tokenCount} tokens)`,
            docs: 'unknown',
            evidence: ev,
          };
        } else if (designSystemRef.found.tokens === 'unknown') {
          designSystemRef.found.tokens = `${rel} (${tokenCount} tokens)`;
        }
      }
      if (STORY_FILE_RE.test(rel)) {
        const text = safeReadBounded(path.join(repoDir, rel));
        if (text === null) continue;
        filesRead.push(prefix + rel);
        const ev = readEvidenceFor(rootGit, rootName, rel, day);
        const title = /title:\s*['"]([^'"]+)['"]/.exec(text)?.[1];
        if (title) {
          const name = title.split('/').at(-1).trim();
          if (name && !foundComponents.has(name)) {
            foundComponents.set(name, { name, file: prefix + rel, platform: 'web', kind: 'design-system', hasPreview: true, evidence: ev });
          }
        }
      }
    }

    // 4. Source scan for custom components, navigation hints, and usage counts (bounded, no source bodies kept)
    onEvent?.({ stage: 'profile-scan', text: 'Counting component usage across screens' });
    // The bound holds across every folder together.
    const sourceFiles = allFiles.filter((rel) => SOURCE_CODE_RE.test(rel)).slice(0, Math.max(0, MAX_SOURCE_SCAN_FILES - sourceTexts.length));
    for (const rel of sourceFiles) {
      const text = safeReadBounded(path.join(repoDir, rel), 64 * 1024);
      if (text === null) continue;
      sourceTexts.push({ rel, text, root });
      const ev = readEvidenceFor(rootGit, rootName, rel, day);
      extractCustomComponentsFromSource(prefix + rel, text, ev, foundComponents);

      if (navigation.pattern === 'unknown') {
        if (/\bTabView\b|\bNavigationSplitView\b|\bNavigationStack\b/.test(text)) {
          navigation.pattern = /\bTabView\b/.test(text) ? 'Tab bar with navigation stack' : 'Navigation stack';
          navigation.evidence = ev;
        } else if (/createBottomTabNavigator|BottomNavigation|BrowserRouter|RouterProvider/.test(text)) {
          navigation.pattern = /Tab|BottomNavigation/.test(text) ? 'Tab bar navigation' : 'Route-based navigation';
          navigation.evidence = ev;
        }
      }
    }
  }

  // Fallback targets from playout.json if manifests had no platform lines
  if (!stack.some((s) => s.category === 'platform') && Array.isArray(project.settings?.targets) && project.settings.targets.length) {
    for (const t of project.settings.targets) {
      const id = typeof t === 'string' ? t : t.id;
      const minOS = typeof t === 'object' ? t.min_os : undefined;
      stack.push({
        id: slugId(`target-${id}`, 'target'),
        key: `Target (${id})`,
        value: [id, minOS].filter(Boolean).join(' · '),
        category: 'platform',
        platform: id,
        ...(minOS ? { minOS } : {}),
        evidence: { kind: 'stated', by: 'playout.json', date: day },
      });
    }
  }

  // Build component catalog: discovered components + resolved component kit defaults
  const catalog = [];
  const seenIds = new Set();

  for (const comp of foundComponents.values()) {
    const id = slugId(comp.name, 'component');
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    const usageRe = new RegExp(`\\b${comp.name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'g');
    let usageCount = 0;
    for (const { text } of sourceTexts) {
      usageCount += (text.match(usageRe) ?? []).length;
    }
    catalog.push(normalizeCatalogEntry({
      id,
      node: inferNodeForComponent(comp.name),
      name: comp.name,
      platform: comp.platform,
      kind: comp.kind,
      source: comp.file,
      built_with: comp.name,
      purpose: comp.hasPreview ? `${comp.name} (previewed in source)` : `${comp.name} from ${comp.file}`,
      variants: 'unknown',
      minimum: 'unknown',
      growth: 'unknown',
      text: 'unknown',
      capacity: 'unknown',
      placement: 'unknown',
      states: 'unknown',
      osFloor: stack.find((s) => s.minOS)?.minOS ?? 'unknown',
      usageCount,
      owner: 'unknown',
      limits: '',
      evidence: comp.evidence,
    }, dateIso));
  }

  // Merge kit catalog entries (preserving all wireframe nodes)
  let resolvedKit = null;
  try { resolvedKit = resolveKit(project, null); } catch { resolvedKit = null; }
  const kitEntries = resolvedCatalog(resolvedKit);
  const kitLabelName = resolvedKit?.kit?.name || project.settings?.kit || 'platform defaults';
  for (const entry of kitEntries) {
    const id = slugId(entry.node, 'node');
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    // Count references to first identifier token of built_with if present in source
    const primarySymbol = /^([A-Z][A-Za-z0-9_]+)/.exec(entry.built_with ?? '')?.[1];
    let usageCount = 'unknown';
    let evidence = { kind: 'assumed', basis: `${kitLabelName} standard control` };
    if (primarySymbol && sourceTexts.length) {
      const symRe = new RegExp(`\\b${primarySymbol}\\b`, 'g');
      let hits = 0;
      let firstHit = null;
      for (const source of sourceTexts) {
        const count = (source.text.match(symRe) ?? []).length;
        if (count > 0) {
          hits += count;
          if (!firstHit) firstHit = source;
        }
      }
      if (hits > 0 && firstHit) {
        usageCount = hits;
        evidence = readEvidenceFor(firstHit.root.git, firstHit.root.name, firstHit.rel, day);
      }
    }
    catalog.push(normalizeCatalogEntry({
      id,
      node: entry.node,
      name: entry.name,
      platform: entry.platform || resolvedKit?.kit?.platform || 'unknown',
      kind: entry.kind || 'sdk',
      source: resolvedKit?.source || kitLabelName,
      built_with: entry.built_with,
      purpose: entry.name,
      variants: entry.drawing?.variant ? [entry.drawing.variant] : 'unknown',
      minimum: entry.size ? `${entry.size.w} x ${entry.size.h}` : 'unknown',
      growth: entry.size?.grow ?? 'unknown',
      text: 'unknown',
      capacity: 'unknown',
      placement: 'unknown',
      states: entry.drawing?.states ?? 'unknown',
      osFloor: resolvedKit?.kit?.min_os || stack.find((s) => s.minOS)?.minOS || 'unknown',
      usageCount,
      owner: 'unknown',
      limits: entry.limits || '',
      evidence,
    }, dateIso));
  }

  // Deduplicate stack & conventions & riskAreas by id
  const dedup = (list) => {
    const map = new Map();
    for (const item of list) if (!map.has(item.id)) map.set(item.id, item);
    return [...map.values()];
  };

  const designSystem = designSystemRef.found ?? {
    name: 'unknown',
    package: 'unknown',
    tokens: 'unknown',
    docs: 'unknown',
    evidence: { kind: 'assumed', basis: `Platform defaults (${kitLabelName})` },
  };

  const profile = normalizeProfile({
    v: PROFILE_SCHEMA_VERSION,
    appId: slugId(project.name || repoName, 'app'),
    appName: project.name || repoName,
    route: 'connected',
    date: dateIso,
    author: by,
    reason: 'Connected repository scan',
    parentDigest,
    sourceMeta: {
      repoName,
      commit: git.dirty || !git.isGit ? null : git.commit,
      dirty: git.dirty,
      scannedAt: dateIso,
      scannedBy: by,
      filesScanned: filesRead.length + sourceTexts.length,
    },
    stack: dedup(stack),
    designSystem,
    navigation,
    conventions: dedup(conventions),
    riskAreas: dedup(riskAreas),
    catalog,
  });

  onEvent?.({ stage: 'profile-scan', text: `Finished reading ${repoName} (${catalog.length} catalog entries)` });
  return profile;
}

/**
 * Emits a versioned portable JSON envelope for `playout profile scan <project> --out profile.json`.
 * Contains the four parts, evidence metadata, and catalog; zero source bodies, absolute paths, credentials, or commands.
 */
export function createPortableEnvelope(profile, { by = 'Engineer', now = new Date() } = {}) {
  const scannedAt = now instanceof Date ? now.toISOString() : String(now);
  const envelope = {
    v: PROFILE_SCHEMA_VERSION,
    kind: ENVELOPE_KIND,
    appId: profile.appId,
    appName: profile.appName,
    evidenceMeta: {
      repoName: profile.sourceMeta?.repoName || profile.appName,
      commit: profile.sourceMeta?.dirty ? null : (profile.sourceMeta?.commit ?? null),
      dirty: Boolean(profile.sourceMeta?.dirty),
      scannedAt: profile.sourceMeta?.scannedAt || scannedAt,
      scannedBy: by,
    },
    stack: profile.stack,
    designSystem: profile.designSystem,
    navigation: profile.navigation,
    conventions: profile.conventions,
    riskAreas: profile.riskAreas,
    ...(profile.supports ? { supports: profile.supports } : {}),
    ...(profile.fixed ? { fixed: profile.fixed } : {}),
    catalog: profile.catalog,
  };
  const check = validatePortableEnvelope(envelope);
  if (!check.ok) {
    throw new Error(`Portable profile envelope failed safety validation: ${check.errors.map((e) => e.msg).join('; ')}`);
  }
  return envelope;
}

// ---------- freshness fingerprinting & coalescing monitor ----------

/**
 * Computes a fast deterministic fingerprint over manifest, rule, and design-system token files in `repoDir`.
 * Used to detect when a connected repository needs a fresh read without re-scanning everything.
 * Takes one folder or a list of the project's code folders; a list of one gives the same print as the folder alone.
 */
export function computeRepoFingerprint(repoDir) {
  const dirs = [].concat(repoDir ?? []).filter((d) => d && fs.existsSync(d));
  if (!dirs.length) return null;
  if (dirs.length > 1) {
    const all = crypto.createHash('sha256');
    for (const d of dirs) all.update(`${d}:${computeRepoFingerprint(d)}\n`);
    return all.digest('hex').slice(0, 24);
  }
  repoDir = dirs[0];
  const hash = crypto.createHash('sha256');
  const git = inspectGitState(repoDir);
  hash.update(`commit:${git.commit ?? 'none'}|dirty:${git.dirty}\n`);
  const interesting = [];
  for (const rel of repoFiles(repoDir)) {
    const base = path.basename(rel);
    if (MANIFEST_NAMES.has(base) || RULE_FILES.includes(rel) || TOKEN_FILE_RE.test(rel) || ADR_FILE_RE.test(rel)) {
      interesting.push(rel);
    }
  }
  interesting.sort();
  for (const rel of interesting) {
    const full = path.join(repoDir, rel);
    try {
      const stat = fs.statSync(full);
      hash.update(`${rel}:${stat.size}:${Math.floor(stat.mtimeMs)}\n`);
    } catch {
      // File disappeared during check.
    }
  }
  return hash.digest('hex').slice(0, 24);
}

/**
 * Coalescing freshness monitor: after local opt-in, checks manifest/design-system fingerprints on debounced file
 * changes, at start, and on a configurable interval. Repeated triggers coalesce into a single queued check/scan.
 */
export function createFreshnessMonitor({
  repoDir,
  debounceMs = 400,
  intervalMs = 15 * 60 * 1000,
  onFingerprintChanged,
  initialFingerprint = null,
}) {
  let lastFingerprint = initialFingerprint;
  let debounceTimer = null;
  let pollTimer = null;
  let watchers = [];
  const dirs = () => [].concat(repoDir ?? []).filter((d) => d && fs.existsSync(d));
  let running = false;
  let queuedAgain = false;
  let stopped = false;
  let checkCount = 0;

  async function runCheck(trigger) {
    if (stopped) return;
    if (running) {
      queuedAgain = true;
      return;
    }
    running = true;
    queuedAgain = false;
    try {
      checkCount += 1;
      const nextFp = computeRepoFingerprint(repoDir);
      if (nextFp && nextFp !== lastFingerprint) {
        const previous = lastFingerprint;
        lastFingerprint = nextFp;
        await onFingerprintChanged?.({ trigger, fingerprint: nextFp, previousFingerprint: previous });
      }
    } finally {
      running = false;
      if (queuedAgain && !stopped) {
        queuedAgain = false;
        scheduleDebounced('coalesced');
      }
    }
  }

  function scheduleDebounced(trigger = 'watch') {
    if (stopped) return;
    clearTimeout(debounceTimer);
    debounceTimer = setTimeout(() => {
      debounceTimer = null;
      runCheck(trigger);
    }, debounceMs);
    debounceTimer.unref?.();
  }

  function start() {
    if (stopped || !dirs().length) return;
    // Check at start.
    runCheck('start');
    // Watch each folder's root for manifest/rule changes (non-recursive fallback if recursive unsupported).
    for (const dir of dirs()) {
      try {
        const watcher = fs.watch(dir, { persistent: false }, (_event, filename) => {
          if (!filename) return scheduleDebounced('watch');
          const name = String(filename).replaceAll('\\', '/');
          const base = path.basename(name);
          if (MANIFEST_NAMES.has(base) || RULE_FILES.includes(name) || TOKEN_FILE_RE.test(name) || ADR_FILE_RE.test(name)) {
            scheduleDebounced('watch');
          }
        });
        watcher.on('error', () => {});
        watchers.push(watcher);
      } catch {
        // A folder that cannot be watched is still checked on the interval.
      }
    }
    // Configurable polling interval while running.
    if (Number.isFinite(intervalMs) && intervalMs > 0) {
      pollTimer = setInterval(() => runCheck('interval'), intervalMs);
      pollTimer.unref?.();
    }
  }

  function stop() {
    stopped = true;
    clearTimeout(debounceTimer);
    clearInterval(pollTimer);
    debounceTimer = null;
    pollTimer = null;
    for (const watcher of watchers) {
      try { watcher.close(); } catch { /* ignore */ }
    }
    watchers = [];
  }

  return {
    start,
    stop,
    trigger: (reason = 'manual') => scheduleDebounced(reason),
    checkNow: () => runCheck('manual'),
    get lastFingerprint() { return lastFingerprint; },
    get checkCount() { return checkCount; },
    get active() { return !stopped; },
  };
}
