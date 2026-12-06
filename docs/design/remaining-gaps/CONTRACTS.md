# Wave 1 Frozen Contracts

Frozen signatures and registration seams for Wave 2 parallel packages (`profile`, `playbook`, `pricing`, `engineering refs`, `assumed facts`, `kits`). Wave 2 packages must not edit Wave 1 files (`src/core/{record,shapes,validate,render}.js`, `src/server/{http,session,store,prompt,pipeline,cli}.js`, `src/web/js/{api,state,frame}.js`).

## 1. Shared contract

### Versioned record extensions (`src/core/record.js`)
- `RECORD_EXT_VERSION = 1`, `HANDOFF_SNAPSHOT_VERSION = 1`, `KIT_CATEGORIES = ['components', 'devices', 'surfaces', 'presets']`, `DEFAULT_STEPS`, `PROTECTED_STEPS = ['research', 'decide']`.
- All new fields on `record` are optional so `v: 1` records without them behave identically:
  - `brief.mode?: 'standard' | 'single'`, `brief.origin?: { feature, version, order }`
  - `facts[id].origin?: 'confirmed' | 'deferred' | 'agent'`, `facts[id].proposed?: boolean`
  - `profileRef?: { v: 1, digest, capturedAt, route?, footingLine?, used?: Record<string, string> }`
  - `engineeringRefs?: Array<{ id, question, decisions, options?, scenarios, owner?, link?, status: 'open'|'decided'|'superseded', effects?, history?, supersededBy?, created, decided? }>`
  - `playbookPin?: { v: 1, revision, playbook, templateText?, scale? }`
  - `departures?: Array<{ id, step?, rule?, scope, slice?, reason, requested, approved?, status: 'pending'|'approved'|'rejected' }>`
  - `slotAnswers?: Record<string, { slot, scopeId, slice?, value, refKind: 'decision'|'convention'|'na', refId?, naReason?, by, at }>` (keyed `slot::scopeId` in slice 1 and `slot::scopeId::n` in a later slice n; read and written only through `slotAnswers(record)` and `withSlotAnswer`)
  - `actuals?: Array<{ id, releaseId, orderId?, amount, unit, scaleId?, scaleRev?, shipDate, evidence, by, seat, at, supersedes? }>`
  - `askProposals?: Array<{ id, base?, subject, key, targets, additions, kitRefs?, applied?, createdAt? }>`
  - `surfaces?: Array<{ id, subjectId, target, kitId, digest, form, state }>`
  - `kitPins?: Partial<Record<'components'|'devices'|'surfaces'|'presets', { id, digest? }>>`
  - `kitTrials?: Partial<Record<'components'|'devices'|'surfaces'|'presets', { id, digest, by?, at? }>>`
  - `comments[].backedIdentity?: { product?: string, engineering?: string }`

### Hand-off snapshot (`record.handoff.snapshot`)
Frozen once on `handOff(record, who, project)`:
```js
{
  v: 1,
  capturedAt: string,
  specVersion: string,
  playbook: object,
  templateText: string | null,
  departures: Departure[],
  pricing: { unit, allowance, slice1, slice2, scale, optionCosts },
  profile: ProfileRef | null,
  kits: Record<string, { id, digest? }>,
  engineeringRefs: EngineeringRef[],
  groundFooting: string | null,
}
```
Read via `handoffSnapshot(record)`. Old hand-offs without `snapshot` return a read-only compatibility view (`legacy: true`) built strictly from stored fields, never live project settings, profile, scale, or kit pins.

### Pure selectors (`src/core/record.js`)
- `recordFingerprint(record)` -> 16-hex deterministic hash (identical in server and browser).
- `effectivePlaybook(record, project, opts?)`, `effectiveSteps(record, project, opts?)`, `effectivePolicy(record, project, opts?)`, `settingsForSlice(record, settings, opts?)`. Pass `{ ignoreFrozenPolicy: true }` only in pure simulators (e.g. playbook trial).
- `briefMode(record)`, `briefOrigin(record)`, `scenarioCount(record, slice = 1)`.
- `eligibleFactAnswer(fact)`, `isFactReadyToContinue(entry)`, `factState(record, factId)`, `factsReadyToContinue(record)`, `factsConfirmedForRelease(record)`.
- `profileReference(record, project?, opts?)`, `kitDigests(record, project?, opts?)`, `activeKitTrials(record)`.
- `engineeringRefs(record)`, `engineeringRefsForSlice(record, slice = 1)`, `openEngineeringHolds(record, project?, opts?)`.
- `approvedDepartures(record)`, `slotAnswers(record)` (the current slice's, by `slotAnswerKey`; `pastSlotAnswers(record)` for earlier slices'), `askProposals(record)`, `surfaceInstances(record)`.
- `priceScaleFor(record, project?, opts?)`, `actualsFor(record, releaseId?)`, `formatSize(n, { unit, scale })`, `totals(record, project?, opts?)`, `totalsWithScale(record, project?, opts?)`.
- `handoffSnapshot(record)`.

### Revision, request identity, and transactions (`src/server/store.js`, `src/server/http.js`)
- `GET /api/projects/:p/features/:f` returns `fingerprint`.
- `POST /api/projects/:p/features/:f/op` accepts optional `{ base, requestId }` and returns `{ record, fingerprint, replayed? }`.
  - Stale `base` -> HTTP 409 `STALE_MESSAGE` (`"This changed. Review the latest version."`).
  - Matching `requestId` + same payload hash -> returns committed response once (`replayed: true`) without re-applying.
  - Matching `requestId` + different payload hash -> HTTP 409.
  - Invalid `requestId` (not `/^[\w-]{1,120}$/`) -> HTTP 400.
- `POST /api/projects/:p/features` accepts optional `{ mode, origin, requestId }` (idempotent child creation).
- `commitTransaction(dir, { files?, featureRecord?, audit?, request?, afterFiles? })` & `recoverTransactions(dir, afterFiles)` in `src/server/store.js`: atomic crash-recoverable writes spanning `.playout/*`, `features/<f>/{record.json,log.jsonl}`, `.playout/audit-log.jsonl`, and request ledgers.
- `resolveSafePath(rootDir, relativePath, { mustExist?, maxBytes?, forbidExecutable?, allowedExtensions? })`: rejects traversal, symlinks escaping `rootDir`, executable extensions, and oversized files.

### Owner and visitor seats (`src/server/session.js`, `src/server/http.js`)
- Visitor-allowed `PERMISSIONS` remain strictly `['app.load', 'ask', 'draft', 'job.stop', 'join', 'me.read', 'me.write', 'op', 'read']`. Every other action defaults to `'owner'`.
- Owner-only actions already defined: `'profile.scan'`, `'profile.apply'`, `'profile.export'`, `'playbook.apply'`, `'playbook.import'`, `'pricing.actual'`, `'pricing.import'`, `'kit.write'`, `'template.read'`.
- `person.identity` is derived from the session (`owner:<cookieHash>` or `visitor:<seatId>`), never exposing cookies or share keys.
- All registered `GET` routes (`readProjection !== false`) automatically run `assertSafeReadQuery(query)` (400 on `path`, `file`, `dir`, `root`, `folder` params or `..`/absolute paths) and mask responses for visitors (`visitorJson` / `sendDownload`).

### HTTP package registration seam (`src/server/http.js`)
```js
registerHttpPackage({
  name: string,
  routes?: [{ method, path, action, handler: (reqCtx, helpers) => any, readProjection?: boolean, priority?: 'before'|'after' }],
  operations?: [{ name, args, lead?, needs?, ownerOnly?, requireBase?, run: (record, args, who, settings, logLines, ctx) => { record, log } }],
  settingsValidators?: [{ id, validate: (dir, files, person, ctx) => void }],
  kitProposers?: [{ kind, propose: (reqCtx, helpers) => any }],
  kitCatalog?: [{ kind, list: () => Promise<any[]> | any[] }],
  onAccept?: (reqCtx, helpers) => Promise<{ record, fingerprint, receipt? } | null> | { record, fingerprint, receipt? } | null,
});
```
Tests can pass `deps.packages: [pkg]` to `startServer` without mutating global state.

---

## 2. Package seams

### Profile (`src/core/profile.js`, `src/server/profile*.js`, `src/server/profile-mcp.js`, `src/web/js/settings/profile.js`)
- **HTTP (`registerHttpPackage`)**:
  - `GET /api/projects/:p/profile` (`action: 'read'`) -> sanitized projection (optional `?rev=<digest>`).
  - `POST /api/projects/:p/profile/proposals` (`action: 'op'`) -> handler calls `helpers.requireOwner(person)` for `scan` and `import`, allows joined visitor for `interview` and `correction`.
  - `POST /api/projects/:p/profile/proposals/:id/apply` (`action: 'profile.apply'`) -> owner engineering apply via `helpers.commitTransaction`.
  - `POST /api/projects/:p/profile/export` (`action: 'profile.export'`) -> owner local export.
  - `onAccept(reqCtx, helpers)` -> transactional acceptance updating profile revision + feature record + receipt in one `helpers.commitTransaction` call (visitor engineering seat queues a profile correction proposal instead of writing files).
- **Core**: `registerReadyCheck('profile', fn)`, `registerRenderExtension('profile', ext)`.
- **Prompts**: `registerPromptHook(stage, 'profile', fn)` for `ground`, `research`, `decisions`, `layout`, `plan`, `build`.
- **CLI (`src/server/cli.js`)**: `registerCliCommand('profile', { usage, options, run })` and `registerCliCommand('mcp', { usage, options, run })`.
- **Web**: `registerApi('profile', factory)`, `registerDeriveSelector('profile', fn)`.

### Playbook (`src/core/playbook-policy.js`, `src/server/playbook*.js`, `src/web/js/settings/{playbook,records,setup}.js`)
- **Core (`src/core/record.js`, `src/core/render.js`)**:
  - `registerPolicyAdapter('playbook', { effectiveSteps, checkBacking, checkSettle })`.
  - `registerReadyCheck('playbook', fn)` (slots, checklists, maxLines).
  - `registerRenderExtension('playbook', { context, specBlocks, orderSections, backlogFields, briefSections })`.
- **HTTP (`registerHttpPackage`)**:
  - `POST /api/projects/:p/playbook/preview` (`action: 'read'` or `'op'`) -> pure simulator using `{ ignoreFrozenPolicy: true }` on a released snapshot, zero disk mutation.
  - `GET /api/projects/:p/playbook/export` (`action: 'read'`) -> portable bundle via `helpers.sendDownload` (excludes identities, roots, commands, tokens).
  - `POST /api/projects/:p/playbook/import` (`action: 'playbook.import'`) -> owner import diff/proposal.
  - `operations`: `requestDeparture`, `approveDeparture`, `setSlotAnswer`.
  - `settingsValidators`: enforce part ownership, guarantees, and schema on `playout.json`, templates, and `setup/apply`.
- **Pipeline (`src/server/pipeline.js`)**: `registerExportHook('playbook-outputs', fn)` for mapped tracker JSON/Markdown outputs.
- **Web**: `registerApi('playbook', factory)`, `registerDeriveSelector('playbook', fn)`, `registerReadyJump('playbook-slot', fn)`.

### Pricing (`src/core/pricing.js`, `src/server/pricing.js`, `src/server/settings-log.js`, `src/web/js/settings/{allowance,history}.js`)
- **Shapes (`src/core/shapes.js`)**: optional `Cost.signature` (`WorkSignature`), `Cost.scaleId`, `Cost.scaleRev`, `Cost.confidence`.
- **Core (`src/core/record.js`)**: uses `priceScaleFor`, `actualsFor`, `formatSize`, `totalsWithScale`, `handoffSnapshot(record).pricing`.
- **HTTP (`registerHttpPackage`)**:
  - `operations`: `recordActual` (`needs: 'pricing.actual'`, `lead: 'engineering'`, args `['string', 'string|null', 'number', 'string', 'string', 'string']`).
  - `GET /api/projects/:p/pricing/examples` (`action: 'read'`, `?signatureId=...`).
  - `POST /api/projects/:p/pricing/import` (`action: 'pricing.import'`).
- **Web**: `registerApi('pricing', factory)`, `registerDeriveSelector('pricing', fn)`.

### Engineering refs (`src/core/engineering-refs.js`, `src/web/js/decide/engineering.js`)
- **Core (`src/core/record.js`, `src/core/render.js`)**:
  - Uses `engineeringRefs`, `engineeringRefsForSlice`, `openEngineeringHolds`.
  - `registerReadyCheck('engineering-refs', fn)` (checks `openEngineeringHolds(record, project, opts)`).
  - `registerRenderExtension('engineering-refs', { specBlocks, orderSections, backlogFields, briefSections })`.
- **HTTP (`registerHttpPackage`)**:
  - `operations`: `flagEngineeringQuestion` (product/engineering), `assignEngineeringRef` (engineering), `resolveEngineeringRef` (engineering).
  - `GET /api/projects/:p/engineering/templates/:id` (`action: 'template.read'`, registered template ID only, never a filesystem path).
- **Prompts**: `registerPromptHook('research', 'engineering-refs', fn)`, `registerPromptHook('build', 'engineering-refs', fn)`.
- **Web**: `registerApi('engineering', factory)`, `registerDeriveSelector('engineering', fn)`, `registerReadyJump('engineering-refs', fn)`.

### Assumed facts (`src/web/js/decide/facts.js`, `src/web/js/steps/decide.js`)
- **Already wired in Wave 1**:
  - `eligibleFactAnswer(fact)`, `isFactReadyToContinue(entry)`, `factsReadyToContinue(record)`, `factsConfirmedForRelease(record)` in `src/core/record.js`.
  - `deferFact(record, factId, who)` in `src/core/record.js`, exposed as `POST F/op { op: 'deferFact', args: [factId] }` in `src/server/http.js`.
  - `requireChoices` (`src/server/http.js`) and `waitingFor` / `confirmProposed` (`src/server/pipeline.js`) split "enough to continue" (confirmed or assumed) from "confirmed for release" (`readyCheck` / `handOff`).
  - `derive()` (`src/web/js/state.js`) exposes `view.factsReady` and `view.factsConfirmed`.
- **Web**: uses `actions.applyOp('deferFact', factId)` (or `actions.applyOpChecked`) and `registerReadyJump('facts', fn)`.

### Kits (`kits/{devices,surfaces,presets}/`, `src/server/{component-kits,kit-proposal,kit-measure}.js`, `src/core/kit-checks.js`, `src/web/js/settings/{kits,kit-review}.js`)
- **Core (`src/core/record.js`)**: `KIT_CATEGORIES`, `kitDigests(record, project, opts)`, `activeKitTrials(record)`. `handOff` blocks any active trial across all kinds.
- **HTTP (`registerHttpPackage`)**:
  - `routes` (`priority: 'before'` so they match before `/api/projects/:p/kits/:k`):
    - `GET /api/projects/:p/kits/by-kind/:kind/:id` (`action: 'read'`)
    - `POST /api/projects/:p/kits/by-kind/:kind/:id/review` (`action: 'kit.write'`)
    - `POST /api/projects/:p/kits/by-kind/:kind/:id/trial` (`action: 'kit.write'`)
  - `kitProposers`: `[{ kind: 'devices'|'surfaces'|'presets', propose: (reqCtx, helpers) => ... }]` dispatched by `POST /api/projects/:p/kits { kind, ... }` while untyped requests keep resolving components.
  - `kitCatalog`: `[{ kind: 'surfaces'|'presets', list: () => ... }]` merged into `GET /api/kits`.
- **Web**: `registerApi('kitsByKind', factory)`, `registerDeriveSelector('kits', fn)`.
