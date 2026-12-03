# Wave 3 Wiring: Ask and Layout

Exact lines for the integration pass. This package edited none of the shared dispatch files (`src/core/{record,shapes,validate,render}.js`, `src/server/{http,session,store,prompt,pipeline,cli}.js`, `src/web/js/{api,state,frame,chrome}.js`, `steps/spec.js`, `layout/handoff.js`, `settings/page.js`, `index.html`, shared CSS). Everything registers through the existing seams.

## 1. Server startup (`src/server/cli.js` and/or `src/server/http.js`)

Call once during server start:

```js
import { registerCapabilitiesServer } from './capabilities.js';

registerCapabilitiesServer();
```

What it wires:
- `loadBuiltInSurfaceKits()`: every `kits/surfaces/*.json` (except `schema.json`) registered for pure measuring.
- `registerCapabilitiesCore()` (`src/core/capabilities.js`):
  - `registerReadyCheck('capabilities', checkCapabilitiesReady)` with lines `capability-outcomes`, `capability-signoff`, `capability-targets`, `capability-surfaces`
  - `registerRenderExtension('capabilities', { specBlocks, orderSections })`
- `registerHttpPackage(capabilitiesHttpPackage)`:
  - `POST /api/projects/:p/features/:f/ask-proposals` (`action: 'ask'`; body `{ job, question }`; only the person who asked or the machine owner; starts no job; idempotent per job)
  - `GET /api/projects/:p/features/:f/surfaces` (`action: 'read'`; `{ kits, frames }` with a measured report per frame)
  - Operations through `POST F/op`: `addAskProposal` (lead product, args `[id, base?]`), `describeOutcome` (lead product), `answerTargetSupport` (lead engineering), `setSurfaceContent` (lead product)
- `registerPromptHook('ask', 'capabilities', askPromptHook)`: surface kits, targets and outcome ids a proposal may name
- `registerPromptHook('layout', 'capabilities', layoutPromptHook)`: each addition in slice 1, its outcomes, absent targets and surface frames
- `registerExportHook('capabilities', surfacesExportHook)`: writes `out/surfaces.json` (measured frames, absent targets) when slice 1 holds an addition

For isolated tests, pass `deps: { packages: [capabilitiesHttpPackage] }` to `startServer()` and call `registerCapabilitiesCore()` / `loadBuiltInSurfaceKits()`, as `test/http/capabilities.test.js` does.

## 2. Browser startup (`src/web/js/app.js`)

`ask.js` already calls `registerCapabilitiesWeb()` the first time the Ask button mounts, and the Layout board imports `layout/surfaces.js`. To have ready-check jumps and `view.capabilities` before Ask mounts, call it before `boot()`:

```js
import { registerCapabilitiesWeb } from './capabilities.js';

registerCapabilitiesWeb();
```

What it wires: `registerCapabilitiesCore()`, `registerApi('capabilities', …)` (`keep(p, f, job, question)`, `surfaces(p, f)`), `registerDeriveSelector('capabilities', …)`, and `registerReadyJump` for the four `capability-*` ids.

## 3. Stylesheet (`src/web/index.html`)

`ensureCapabilityStyles()` injects the link at runtime today. To load it with the page instead, add next to the other stylesheet links:

```html
<link rel="stylesheet" href="/web/css/capabilities.css">
```

## 4. Hand-off "Fix in" buttons (`src/web/js/layout/handoff.js`)

The `FIX` table has no rows for the new ready lines, so they show without a Fix button. Add:

```js
'capability-outcomes': ['layout', 'Fix in Layout'], 'capability-surfaces': ['layout', 'Fix in Layout'],
'capability-signoff': ['decide', 'Fix in Decide'], 'capability-targets': ['decide', 'Fix in Decide'],
```

Better still, if hand-off dispatches through `readyJump(l.id)` when one is registered, the outcome line opens the exact outcome editor and the sign-off line opens the Review addition dialog.

## 5. Optional

- **Persist on the Ask job** (`src/server/http.js`, `runAsk`): the proposal is saved when the asker presses "Keep this addition" (or automatically by `ask.js` after a done job). To keep it without a browser, call after a successful run:
  ```js
  import { keepAskProposal } from '../core/capabilities.js';
  // if (result.proposal) save keepAskProposal(record, result.proposal, { job: id, question, answer: result.answer, footing: result.footing, sources: result.sources, featureId: f }, who, project.settings).record
  ```
- **Review checks** (`src/server/review.js`, `runChecks`): append the surface fit result:
  ```js
  import { surfaceProjection } from './capabilities.js';
  import { surfaceCheckResult } from './checks.js';
  const surfaceCheck = surfaceCheckResult(surfaceProjection(ctx.project, ctx.record)); // null when there are no frames
  if (surfaceCheck) result.checks = [...(result.checks ?? []), surfaceCheck]; // { name, ok, output } like the measured checks
  ```
- **Surface pictures on export** (`src/server/pipeline.js`, inside `if (record.stage.layout && pictures)`):
  ```js
  import { absentTargets, surfaceProjection } from './capabilities.js';
  import { renderSurfaces } from './sheets.js';
  import { surfaceContent } from '../core/capabilities.js';
  const { kits, frames } = surfaceProjection(project, record);
  await renderSurfaces({ frames, kits, absent: absentTargets(project, record) }, { outDir: path.join(out, 'surfaces'), contentOf: (f) => surfaceContent(record, record.surfaces.find((s) => s.id === f.id) ?? {}) });
  ```
- **Layout staleness** (`src/core/record.js`, `layoutVersion`): editing surface sample text or an outcome's wording marks the layout stale. Skip `record.surfaces[].content` if that is too eager.
- **First use from shipped features**: `shippedCapabilityKeys(dir, featureId)` already feeds `addAskProposal`; nothing to wire.
