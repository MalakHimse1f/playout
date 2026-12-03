# Wave 2 · Playbook: Policy, Trial Contracts, and Integration Wiring

Status: Core policy and trial contracts published in commit 1 (frozen for Kits / F and Small changes / G). Server and web wiring lines below are for Wave 4 integration.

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

## 2. Server Contract & Wiring (`src/server/playbook.js`)

*(Will be completed alongside server implementation.)*

- HTTP package factory: `createPlaybookPackage()` registered via `registerHttpPackage(createPlaybookPackage())` or passed in `startServer({ deps: { packages: [createPlaybookPackage()] } })`.
- Routes:
  - `POST /api/projects/:p/playbook/preview` (`action: 'read'`)
  - `GET /api/projects/:p/playbook/export` (`action: 'read'`)
  - `POST /api/projects/:p/playbook/import` (`action: 'playbook.import'`)
  - `GET /api/projects/:p/playbook/proposals` (`action: 'read'`)
  - `POST /api/projects/:p/playbook/proposals` (`action: 'op'`)
  - `POST /api/projects/:p/playbook/proposals/:id/approve` (`action: 'op'`)
  - `GET /api/projects/:p/playbook/roles` (`action: 'read'`)
  - `POST /api/projects/:p/playbook/roles` (`action: 'playbook.apply'`)
  - `POST /api/projects/:p/playbook/invites` (`action: 'playbook.apply'`)
  - `POST /api/projects/:p/playbook/invites/claim` (`action: 'op'`)
- Feature operations (`POST F/op`): `requestDeparture`, `approveDeparture`, `setSlotAnswer`, `backRole`, `pinPlaybook`.
- Settings validator: `playbook-settings` (validates extended schema, eight guarantees, and part ownership on `playout.json`, templates, `setup/apply`, and undo/restore).
- Pipeline export hook: `registerExportHook('playbook-outputs', exportPlaybookOutputs)`.

---

## 3. Web Wiring (Wave 4 Integration)

*(Exact wiring lines will be finalized once web modules are committed.)*
