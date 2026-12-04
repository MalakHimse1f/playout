import { libraryKit } from '../core/library.js';
import { createHash } from 'node:crypto';
import { PLATFORMS, TEXT_FIXES } from '../core/layout-studio.js';
import { editLayout, layoutConfiguration, Refused } from '../core/record.js';
import { deviceKitsFor, resolveKit, studioCatalog } from './component-kits.js';
import { measureLayouts } from './layout-measure.js';

const sdk = { ios: 'SwiftUI', android: 'Material', web: 'HTML', mac: 'AppKit / SwiftUI', windows: 'WinUI' };
const sdkControls = new Set(['action', 'alert', 'button', 'chips', 'field', 'list', 'nav', 'nav-item', 'panes', 'picker', 'row', 'section', 'seg', 'sheet', 'stepper', 'tab', 'tabs', 'text', 'toggle']);

export function componentOptions(part, platform, catalog) {
  const entries = catalog.filter((item) => (item.platform === platform || (item.platform === 'desktop' && ['web', 'windows'].includes(platform))) && item.node === part.node);
  if (sdkControls.has(part.node) && !entries.some((item) => item.kind === 'sdk')) {
    entries.push({ id: 'sdk', name: `${sdk[platform]} ${part.node === 'seg' ? 'segmented control' : part.node.replaceAll('-', ' ')}`, kind: 'sdk', builtWith: `Platform SDK · ${sdk[platform]}` });
  }
  return [...entries, { id: 'new', name: 'New custom component', kind: 'custom', builtWith: `Build ${part.name} for the feature` }];
}

export function studioOptions(project, record) {
  if (!record.stage.layout) return {};
  let catalog = [];
  try { catalog = studioCatalog(project, record); } catch { /* the feature reports a missing kit separately */ }
  return Object.fromEntries(Object.keys(PLATFORMS).map((platform) => [platform, Object.fromEntries(
    record.stage.layout.parts.map((part) => {
      const options = componentOptions(part, platform, catalog);
      return [part.id, { options: options.map(({ paint, ...option }) => option), proposed: options.find((item) => item.builtWith === part.built_with)?.id ?? options[0]?.id }];
    }))]));
}

export function chosenComponent(record, project, request) {
  const part = record.stage.layout?.parts.find(({ id }) => id === request.part);
  if (!part || !Object.hasOwn(PLATFORMS, request.platform)) throw new Refused('Choose a part and platform from the layout.');
  if (request.value === null) return null;
  let catalog = [];
  try { catalog = studioCatalog(project, record); } catch { /* fall back to the platform and custom options */ }
  const option = componentOptions(part, request.platform, catalog).find(({ id }) => id === request.value);
  if (!option) throw new Refused('This component choice is no longer available.');
  return option;
}

function drawing(record, project) {
  let kit;
  try { kit = resolveKit(project, record); } catch { /* fall back to the base wireframe */ }
  return { ...record.stage.layout, libraryKit: libraryKit(kit), appComponents: project.settings.layoutComponents, deviceKits: deviceKitsFor(project, record),
    componentKit: kit?.status === 'built-in' || kit?.status === 'legacy' ? undefined : kit?.kit };
}

export function layoutCheckKey(record, project) {
  const { studio, componentKit, appComponents, ...drawn } = drawing(record, project);
  return createHash('sha256').update(JSON.stringify([2, drawn, studio?.edits, studio?.components, studio?.library, componentKit, appComponents, layoutConfiguration(record, project.settings)])).digest('hex');
}

export async function checkLayout(record, project, measure = measureLayouts) {
  const key = layoutCheckKey(record, project);
  const configuration = layoutConfiguration(record, project.settings);
  try {
    const [report] = await measure(record, project.settings, [drawing(record, project)]);
    return { ...report, key, configuration };
  } catch (error) {
    return { key, configuration, states: 0, issues: [], notes: [], error: error.message };
  }
}

export async function tryLayoutFixes(record, project, request, who, measure = measureLayouts) {
  const variants = Object.keys(TEXT_FIXES).map((value) => editLayout(record, { ...request, kind: 'text', value }, who, project.settings).record);
  const reports = await measure(record, project.settings, variants.map((variant) => drawing(variant, project)));
  const forPart = (item) => item.kind === 'text' && item.screen === request.screen && item.part === request.part;
  return Object.keys(TEXT_FIXES).map((value, i) => ({ value, issue: reports[i].issues.find(forPart), states: reports[i].states,
    issues: reports[i].issues.length }));
}

