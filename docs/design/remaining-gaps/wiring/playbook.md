# Wave 2 · Playbook: Policy, Trial Contracts, and Integration Wiring

Status: Core policy, server package, and settings UI implemented. Policy and trial contracts remain frozen from commit 1 (`79865a0`) for Kits (`F`) and Small changes (`G`).

---

## 1. Frozen Core Policy & Trial Contract (`src/core/playbook-policy.js`)

Pure ESM, zero Node APIs (runs identically in server and browser).

### Schema extension (`playout.json.playbook`)

All fields are optional; legacy `playout.json` files without them behave identically.

```ts
type PlaybookExtension = {
  slots?: Array<{
    id: string; // /^[a-z0-9][a-z0-9-]*$/
    label: string; // 1..80 chars
    level: 'scenario' | 'slice';
    sizes?: Array<'fix' | 'improvement' | 'feature'>;
    readers?: Array<'product' | 'engineering' | 'design' | 'qa' | 'all'>;
    screenOnly?: boolean;
    hint?: string;
  }>;
  checklists?: Partial<Record<'fix' | 'improvement' | 'feature', string[]>>;
  checklistDefs?: Record<string, {
    label: string;
    evidence: Array<'decision' | 'fact' | 'convention'>;
    factKind?: string;
    state?: string;
    slotId?: string;
  }>;
  backingRules?: Array<{
    id?: string;
    when: 'any' | 'screen' | 'system' | 'scope' | 'order' | 'departure' | 'high-risk';
    roles: string[]; // >= 2 distinct roles
  }>;
  skipWhen?: Array<{
    step: 'scope' | 'layout' | 'backlog'; // never brief, research, decide, spec
    when: 'screenless' | 'fix' | 'single-slice';
  }>;
  outputs?: {
    format?: 'open-md' | 'tracker-json' | 'work-order-md';
    tracker?: 'GitHub' | 'Linear' | 'Jira' | 'Shortcut' | 'Custom';
    fields?: Record<string, OutputSourceField>; // whitelisted OUTPUT_SOURCE_FIELDS only
    harness?: 'work-order-md' | 'agent-brief-md' | 'backlog-json' | 'gherkin-feature';
  };
  maxLines?: {
    spec?: number; // 10..2000
    scenario?: number; // 3..200
    width?: number; // 40..160, default 80
    label?: string;
  };
  writingNotes?: Array<string | { id?: string; text: string }>;
  holdOpenEngineering?: boolean;
  scale?: { id: string; rev?: string; baseUnit?: string; bands: Array<{ label: string; max: number }> };
};
```

### Key exports for Kits (`F`), Small changes (`G`), and Integration

- **Constants:** `PLAYBOOK_SCHEMA_VERSION`, `BUNDLE_SCHEMA_VERSION`, `GUARANTEES`, `MANDATORY_STEPS`, `SKIPPABLE_STEPS`, `KNOWN_STEPS`, `FEATURE_SIZES`, `SLOT_LEVELS`, `SLOT_READERS`, `BACKING_WHEN`, `SKIP_WHEN`, `OUTPUT_FORMATS`, `OUTPUT_TRACKERS`, `OUTPUT_HARNESSES`, `OUTPUT_SOURCE_FIELDS`, `CHECKLIST_ITEMS`, `PLAYBOOK_PARTS`, `PLAYBOOK_PRESETS`.
- **Validation:** `validatePlaybook(playbook) -> { ok, errors: [{ path, msg, guarantee?, guaranteeText?, alternative? }] }`.
- **Ownership:**
  - `partForKey(key) -> partId`
  - `changedPlaybookParts(beforeSettings, afterSettings, templateFiles?) -> { parts, requiredSeats, jointRequired }`
  - `checkPartOwnership({ parts, person, approvals }) -> { ok, missing, reason }`
  - Part owners: `lead` (`backers`, `backingRules`), `engineering` (`slots`, `required_states`, `maxLines`, `signoff`, `acceptance`, `inflight`, `stop`, `skipWhen`, `holdOpenEngineering`, `scale`, `outputs`), `product` (`facts`, `writingNotes`), `joint` (`steps`, `template`, `checklists`, `checklistDefs`, `templates/*.md`), `anyone` (`words`).
- **Effective steps & screenless:**
  - `isScreenless(record) -> 'unknown' | true | false`
  - `effectiveStepsAdapter(record, project, currentSteps?, opts?) -> string[]`
- **Backing & two-human identity enforcement:**
  - `proposalDigest(comment, outcome) -> string`
  - `requiredBackingRoles(record, comment, project?, opts?) -> string[]`
  - `commentBackingSummary(record, comment, project?, opts?) -> { required, outcomes, byRole, identitiesByRole, agreedOutcome, missingRoles, duplicateIdentity, waitingForSecondPerson, canSettle }`
  - `playbookPolicyAdapter` (`{ effectiveSteps, checkBacking, checkSettle }`)
- **Pure feature operations (returning `{ record, log }`):**
  - `setSlotAnswer(record, { slot, scopeId, value, refKind, refId?, naReason? }, who, project?)`
  - `requestDeparture(record, { step?, rule?, scope?, reason }, who, project?)`
  - `approveDeparture(record, departureId, decision, who, project?, assignedRoles?)`
  - `backRole(record, commentId, role, outcome, who, project?, assignedRoles?)`
  - `pinPlaybook(record, project?, revision?, who?)`
- **Ready checks & rendering:**
  - `playbookReadyChecks(record, project?, opts?) -> ReadyLine[]` (`playbook-slots`, `playbook-checklist`, `playbook-length`)
  - `playbookRenderExtension()` (`{ context, specBlocks, orderSections, backlogFields, briefSections }`)
  - `mapWorkOrders(record, project?, opts?) -> { format, tracker, harness, fields, items } | null`
  - `renderMappedOutputsMarkdown(mapped) -> string`
  - `registerPlaybookCore({ registerReadyCheck, registerPolicyAdapter, registerRenderExtension })`
- **Pure trial simulator (shared contract with Kits rule-preset trials):**
  - `simulatePlaybookOnRecord(record, savedSettings, proposedSettings, opts?)`
  - `simulatePlaybookTrial(records, savedSettings, proposedSettings, { selectedId?, knownKits?, assignedRoles? })`
    - Evaluates the exact same released snapshot twice with `{ ignoreFrozenPolicy: true }` (zero disk mutation).
    - Returns `{ hasPastSlices, noHistoricalTrial, comparedCount, wouldFailCount, selectedId, selected, releasedResults, draftResults, validation, fieldDiff, missingBindings }`.
    - When no released snapshot exists, `hasPastSlices: false`, `noHistoricalTrial: true`, and `draftResults` holds the separate labeled current-draft preview.
- **Portable bundles & diff:**
  - `diffPlaybooks(beforePlaybook, afterPlaybook, templateChanges?)`
  - `createPortableBundle(settings, { templateText?, kitRefs?, exportedAt? })`
  - `validatePortableBundle(bundle, { knownKits?, assignedRoles? })`

---

## 2. Exact Wave 4 Integration Wiring Lines

### A. Server boot (`src/server/http.js` or server bootstrap)

```js
import { registerPolicyAdapter, registerReadyCheck } from '../core/record.js';
import { registerRenderExtension } from '../core/render.js';
import { registerPlaybookCore } from '../core/playbook-policy.js';
import { createPlaybookPackage, exportPlaybookOutputs } from './playbook.js';
import { registerExportHook } from './pipeline.js';

registerPlaybookCore({ registerReadyCheck, registerPolicyAdapter, registerRenderExtension });
registerHttpPackage(createPlaybookPackage());
registerExportHook('playbook-outputs', exportPlaybookOutputs);
```

### B. Pinning playbook on new features (`src/server/pipeline.js` -> `createFeature`)

Right after `record.kitPin = ...` in `createFeature`:

```js
const proj = readProject(projectDir);
record.playbookPin = {
  v: 1,
  revision: proj.revision ?? null,
  playbook: structuredClone(proj.settings.playbook ?? {}),
  templateText: proj.settings.templateText ?? null,
  scale: proj.settings.playbook?.scale ?? proj.settings.scale ?? null,
};
```

### C. Web boot (`src/web/js/app.js`)

```js
import { registerPolicyAdapter, registerReadyCheck } from '/core/record.js';
import { registerRenderExtension } from '/core/render.js';
import { registerPlaybookCore } from '/core/playbook-policy.js';
import { registerPlaybookWeb } from './settings/playbook.js';

registerPlaybookCore({ registerReadyCheck, registerPolicyAdapter, registerRenderExtension });
registerPlaybookWeb();
```

### D. Stylesheet (`src/web/index.html`)

Add beside `settings.css` (note: `playbook.js` also lazily injects it if absent):

```html
<link rel="stylesheet" href="/web/css/playbook.css">
```

### E. Dirty-bar field descriptors (`src/web/js/settings/model.js` -> `fields(base, draft)`)

Add inside the `playbook` group in `fields(base, draft)` so the bottom Save bar tracks diffs for the extended playbook fields:

```js
{ sec: 'playbook', path: ['playbook', 'skipWhen'], label: 'Conditional skips', say: (v) => (v?.length ? v.map((r) => `${r.step} when ${r.when}`).join(', ') : 'None') },
{ sec: 'playbook', path: ['playbook', 'slots'], label: 'Detail profile slots', say: (v) => (v?.length ? v.map((s) => s.label).join(', ') : 'None') },
{ sec: 'playbook', path: ['playbook', 'checklists'], label: 'Decision checklists', say: (v) => (v && Object.keys(v).length ? Object.entries(v).map(([k, a]) => `${k}: ${a.join(', ')}`).join(' · ') : 'Default') },
{ sec: 'playbook', path: ['playbook', 'maxLines'], label: 'Length limit', say: (v) => (v?.spec ? `${v.spec} lines at ${v.width ?? 80} chars` : 'Off') },
{ sec: 'playbook', path: ['playbook', 'backingRules'], label: 'Backing rules', say: (v) => (v?.length ? v.map((r) => `${r.when}: ${r.roles.join(', ')}`).join(' · ') : 'Core seats only') },
{ sec: 'playbook', path: ['playbook', 'outputs'], label: 'Output mapping', say: (v) => (v ? [v.tracker, v.format, v.harness].filter(Boolean).join(' · ') : 'Open format only') },
{ sec: 'playbook', path: ['playbook', 'writingNotes'], label: 'Writing notes', say: (v) => (v?.length ? `${v.length} notes` : 'None') },
```

### F. Spec / Ready-check links (`src/web/js/steps/spec.js` or `src/web/js/layout/handoff.js`)

Exported helpers in `src/web/js/settings/playbook.js` ready to mount in Spec / Ready-check:
- `slotAnswerPanel(ctx, record)` — opens exact slot editor when clicking a `playbook-slots` ready-check failure (also registered on `registerReadyJump('playbook-slots', ...)`).
- `departureDialog(ctx, record)` — opens the **Request departure** dialog from Spec / Layout.

### G. Contract / Existing-Test Notes for Wave 4

- `validatePlaybookSettingsWrite` strictly enforces joint two-human ownership on `playbook.steps`, `playbook.template`, `playbook.checklists`, and `templates/*.md`, plus single-seat ownership on `backers`/`backingRules` (`lead`), `slots`/`required_states`/`signoff`/`outputs`/`skipWhen`/`maxLines`/`inflight`/`acceptance`/`stop` (`engineering`), and `facts`/`writingNotes` (`product`).
- Any pre-Wave-2 HTTP tests that modify `playbook.template` or `playbook.steps` as a single `lead` without a joint proposal (e.g. legacy template-write tests in `test/http/api.test.js`) should either test with two distinct identities approving a proposal first or mount the playbook validator explicitly when testing ownership rules.
