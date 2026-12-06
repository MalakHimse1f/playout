// Server package for Wave 2 Engineering refs (DESIGN.md section C, CONTRACTS.md).
// Registers HTTP routes/operations via registerHttpPackage and prompt hooks via registerPromptHook.
import fs from 'node:fs';
import path from 'node:path';

import {
  DEFAULT_ADR_TEMPLATE, activeEngineeringRefs, assignEngineeringRef, engineeringRefsForOrder,
  filterAcceptedProfileRecords, flagEngineeringQuestion, formatEngineeringEffect, openedBeforePinning, pinnedParentRefs,
  raiseEngineeringStop, registerEngineeringRefsCore, resolveEngineeringRef, resolveEngineeringStop,
  unregisterEngineeringRefsCore,
} from '../core/engineering-refs.js';
import { planOrders } from '../core/record.js';
import { registerHttpPackage, unregisterHttpPackage } from './http.js';
import { registerPromptHook, unregisterPromptHook } from './prompt.js';
import { readJson, readText, resolveSafePath } from './store.js';

const TEMPLATE_ID = /^[a-z0-9][a-z0-9-]{0,63}$/;
const MAX_TEMPLATE_BYTES = 128 * 1024;

/** Reads the list of registered engineering ADR templates from playout.json without exposing raw paths. */
export function registeredEngineeringTemplates(settings = {}) {
  const raw = settings?.playbook?.engineeringTemplates;
  const entries = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (item && typeof item === 'object' && TEMPLATE_ID.test(String(item.id ?? '')) && typeof item.file === 'string') {
        entries.push({ id: item.id, name: String(item.name || item.id), file: item.file, source: 'project' });
      }
    }
  } else if (raw && typeof raw === 'object') {
    for (const [id, value] of Object.entries(raw)) {
      if (!TEMPLATE_ID.test(id)) continue;
      if (typeof value === 'string') entries.push({ id, name: id, file: value, source: 'project' });
      else if (value && typeof value === 'object' && typeof value.file === 'string') {
        entries.push({ id, name: String(value.name || id), file: value.file, source: 'project' });
      }
    }
  }
  const hasDefault = entries.some((e) => e.id === 'default');
  if (!hasDefault) {
    entries.unshift({ id: 'default', name: 'Default ADR template', file: null, source: 'built-in' });
  }
  return entries;
}

/** Loads one registered engineering template by ID (never accepts a raw filesystem path). */
export function readRegisteredEngineeringTemplate(projectDir, settings, templateId, helpers = {}) {
  const id = String(templateId ?? '');
  if (!TEMPLATE_ID.test(id)) {
    const err = helpers.bad ? helpers.bad('Use a registered engineering template ID, not a file path.') : new Error('Invalid template ID.');
    throw err;
  }
  const entry = registeredEngineeringTemplates(settings).find((t) => t.id === id);
  if (!entry) {
    const err = helpers.missing ? helpers.missing(`There is no registered engineering template "${id}".`) : new Error(`Unknown template "${id}".`);
    throw err;
  }
  if (!entry.file) {
    return { id: entry.id, name: entry.name, text: DEFAULT_ADR_TEMPLATE, source: 'built-in' };
  }
  const dotDir = path.join(path.resolve(projectDir), '.playout');
  const resolver = helpers.resolveSafePath ?? resolveSafePath;
  const file = resolver(dotDir, entry.file, {
    mustExist: true,
    maxBytes: MAX_TEMPLATE_BYTES,
    forbidExecutable: true,
    allowedExtensions: ['.md', '.txt'],
  });
  const text = readText(file);
  if (text === null) {
    const err = helpers.missing ? helpers.missing(`Registered engineering template "${id}" is missing on disk.`) : new Error('Template missing.');
    throw err;
  }
  return { id: entry.id, name: entry.name, text, source: 'project' };
}

/** Collects accepted engineering/architecture records from a project profile (B) or project metadata. */
export function collectAcceptedProfileRecords(project, record) {
  // A gap child keeps the records its parent had when the gap opened, never the live settings (PL-076).
  if (Array.isArray(record?.engineeringContext?.records)) return record.engineeringContext.records;
  const candidates = [];
  if (Array.isArray(project?.profile?.records)) candidates.push(...project.profile.records);
  if (Array.isArray(project?.profileRef?.records)) candidates.push(...project.profileRef.records);
  if (Array.isArray(project?.settings?.engineeringRecords)) candidates.push(...project.settings.engineeringRecords);
  if (Array.isArray(record?.stage?.ground?.records)) candidates.push(...record.stage.ground.records);

  // Read pinned or current project profile revision if present on disk under .playout/profile/.
  if (project?.dir) {
    const profileDir = path.join(path.resolve(project.dir), '.playout', 'profile');
    const pinnedDigest = record?.profileRef?.digest ?? project?.profileRef?.digest;
    const current = readJson(path.join(profileDir, 'current.json'), null);
    const digest = pinnedDigest || current?.digest || current?.current;
    if (typeof digest === 'string' && /^[a-z0-9_-]{4,80}$/i.test(digest)) {
      const revDir = path.join(profileDir, 'revisions', digest);
      const recordsFile = path.join(revDir, 'records.json');
      if (fs.existsSync(recordsFile)) {
        const parsed = readJson(recordsFile, null);
        if (Array.isArray(parsed)) candidates.push(...parsed);
        else if (Array.isArray(parsed?.records)) candidates.push(...parsed.records);
      }
      const catalogFile = path.join(revDir, 'catalog.json');
      if (fs.existsSync(catalogFile)) {
        const catalog = readJson(catalogFile, null);
        if (Array.isArray(catalog?.records)) candidates.push(...catalog.records);
      }
      const profileMd = readText(path.join(revDir, 'PROFILE.md'));
      if (profileMd && profileMd.startsWith('---')) {
        const end = profileMd.indexOf('\n---', 3);
        if (end > 3) {
          try {
            const front = JSON.parse(profileMd.slice(3, end).trim());
            if (Array.isArray(front?.records)) candidates.push(...front.records);
            if (Array.isArray(front?.engineeringRecords)) candidates.push(...front.engineeringRecords);
          } catch {
            // Front matter may use another layout; ignore non-JSON front matter safely.
          }
        }
      }
    }
  }

  const accepted = filterAcceptedProfileRecords(candidates);
  const deduped = [];
  const seen = new Set();
  for (const item of accepted) {
    const key = `${item.id || ''}|${item.link}`;
    if (seen.has(key)) continue;
    seen.add(key);
    deduped.push(item);
  }
  return deduped;
}

// A gap opened before PL-076 pinned nothing, so it still reads today's engineering settings; its prompts say so (PL-123).
const UNPINNED_GAP_NOTE = "This gap was opened before Playout pinned its parent release's engineering context: these are today's engineering settings, not the parent release's. If one conflicts with the released parent, raise an engineering stop instead of following it.";
const unpinnedGap = openedBeforePinning;

/** Prompt hook for the `research` stage: imports accepted engineering records as linked constraints. */
export function researchEngineeringPromptHook({ project, record, block }) {
  const accepted = collectAcceptedProfileRecords(project, record);
  if (!accepted.length) return null;
  return block(
    'Accepted engineering records (constraints from project profile; cite links in settled lines or option exclusions; do not summarize or rewrite)',
    unpinnedGap(record) ? { note: UNPINNED_GAP_NOTE, records: accepted } : accepted,
  );
}

/** Engineering refs as the build prompt lists them, with their effects named from `record`. */
export function engineeringRefLines(refs, record, project) {
  const unit = project?.settings?.unit ?? 'days';
  return refs.map((r) => ({
    id: r.id,
    question: r.question,
    owner: r.owner || 'Engineering',
    link: r.link || null,
    status: r.status,
    // A pinned parent ref (PL-076) is a line already: its consequences were worded from the parent's record.
    consequences: Array.isArray(r.effects) || !Array.isArray(r.consequences)
      ? (r.effects ?? []).map((e) => formatEngineeringEffect(e, record, unit)).filter(Boolean)
      : r.consequences,
  }));
}

/** Prompt hook for the `build` stage: lists applicable engineering records and the engineering stop rule. */
export function buildEngineeringPromptHook({ project, record, extra, block }) {
  const orders = planOrders(record);
  const selected = Array.isArray(extra?.orders) && extra.orders.length
    ? orders.filter((o) => extra.orders.includes(o.id))
    : orders;
  const seen = new Map();
  if (selected.length) {
    for (const order of selected) {
      for (const ref of engineeringRefsForOrder(record, order)) seen.set(ref.id, ref);
    }
  } else {
    for (const ref of [...activeEngineeringRefs(record), ...pinnedParentRefs(record)]) seen.set(ref.id, ref);
  }
  // A gap child also works under the parent's references for its order, as pinned when the gap opened (PL-076); the
  // order's refs carry them (PL-177), listed after the child's own.
  const lines = engineeringRefLines([...seen.values()].sort((a, b) => Number('pinnedId' in a) - Number('pinnedId' in b)), record, project);
  if (!lines.length) return null;
  return block('Engineering records', {
    ...(unpinnedGap(record) ? { note: UNPINNED_GAP_NOTE } : {}),
    records: lines,
    stop_rule: 'If you hit an unmade architecture or engineering decision, stop: list it in `engineering` with the record id as `ref`, for the record owner. Do not put it in `questions`, which are for product.',
  });
}

/** HTTP package descriptor for registerHttpPackage() or startServer({ deps: { packages: [...] } }). */
export const engineeringHttpPackage = {
  name: 'engineering-refs',
  routes: [
    {
      method: 'GET',
      path: '/api/projects/:p/engineering/templates',
      action: 'template.read',
      handler: ({ params }, helpers) => {
        const dir = helpers.projectDirOf(params.p);
        const { settings } = helpers.projectOf(dir);
        return {
          templates: registeredEngineeringTemplates(settings).map(({ id, name, source }) => ({ id, name, source })),
        };
      },
    },
    {
      method: 'GET',
      path: '/api/projects/:p/engineering/templates/:id',
      action: 'template.read',
      handler: ({ params }, helpers) => {
        const dir = helpers.projectDirOf(params.p);
        const { settings } = helpers.projectOf(dir);
        return readRegisteredEngineeringTemplate(dir, settings, params.id, helpers);
      },
    },
  ],
  operations: [
    {
      name: 'flagEngineeringQuestion',
      args: ['object'],
      lead: 'product',
      run: (record, [input], who) => flagEngineeringQuestion(record, input, who),
    },
    {
      name: 'assignEngineeringRef',
      args: ['string', 'object'],
      lead: 'engineering',
      run: (record, [refId, input], who) => assignEngineeringRef(record, refId, input, who),
    },
    {
      name: 'resolveEngineeringRef',
      args: ['string', 'object'],
      lead: 'engineering',
      run: (record, [refId, input], who) => resolveEngineeringRef(record, refId, input, who),
    },
    {
      name: 'raiseEngineeringStop',
      args: ['string', 'object'],
      needs: 'op.order-state',
      lead: 'engineering',
      run: (record, [orderId, input], who) => raiseEngineeringStop(record, orderId, input, who),
    },
    {
      name: 'resolveEngineeringStop',
      args: ['string', 'object'],
      lead: 'engineering',
      run: (record, [orderId, input], who) => resolveEngineeringStop(record, orderId, input, who),
    },
  ],
};

export function registerEngineeringRefsServer() {
  registerEngineeringRefsCore();
  registerHttpPackage(engineeringHttpPackage);
  registerPromptHook('research', 'engineering-refs', researchEngineeringPromptHook);
  registerPromptHook('build', 'engineering-refs', buildEngineeringPromptHook);
}

export function unregisterEngineeringRefsServer() {
  unregisterPromptHook('research', 'engineering-refs');
  unregisterPromptHook('build', 'engineering-refs');
  unregisterHttpPackage(engineeringHttpPackage.name);
  unregisterEngineeringRefsCore();
}
