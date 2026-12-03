# Wave 4 Wiring: Small changes (G · One scenario for a fix or mid-build gap)

Exact lines for the integration pass. No shared dispatch file was edited in Wave 3. Everything below registers through the Wave 1 seams.

New files: `src/core/single-slice.js`, `src/server/gaps.js`, `src/web/js/single.js`, `src/web/js/backlog/gap.js`, `src/web/css/small-changes.css`, `test/core/single-slice.test.js`, `test/http/small-changes.test.js`.
Owned files changed: `src/web/js/views/project.js`, `src/web/js/backlog/pane.js`, `guidance/stages/{decisions,plan}.md`.

## 1. Server and CLI startup (`src/server/cli.js` and/or `src/server/http.js`)

```js
import { registerSmallChangesServer } from './gaps.js';

registerSmallChangesServer();
```

It wires:
- `registerReadyCheck('single-slice', ...)`: line `Exactly one scenario` for `brief.mode: "single"` records only. Counts scenario rows (decisions on the path plus scenarios by convention), later-slice decisions, extra branches (`adds` effects), enabling orders and scenario orders.
- `registerStageCheck('decisions', 'single-slice', ...)` and `registerStageCheck('plan', 'single-slice', ...)`: one decision (or one settled scenario with a then), no `adds`, one scenario order, zero enabling orders.
- `registerHttpPackage(smallChangesHttpPackage)`:
  - `GET  /api/projects/:p/features/:f/gaps` (`action: 'read'`): `{ feature, mode, origin, single, children: [{ id, title, order, version, mode, state, handedOff, released, workOrders }] }`.
  - `POST /api/projects/:p/features/:f/gaps` (`action: 'gap.open'`, owner only by default and in the handler): body `{ cause: 'uncovered', order, state, blocks? }`. Causes `differs` and `choice` return 400 and open nothing. The parent must be handed off. The request id is derived from (feature, order, normalized state) and the child id is canonical (`<feature>-gap-<6 hex>`), so repeated reports replay one child. `blocks: true` holds only the originating order.
  - Operation `useFullPath` (`args: ['string?']`, `lead: 'product'`): `brief.mode` becomes `standard`, `brief.converted = { from: 'single', by, at, why? }`, log op `full-path`. Choices, prices and log are kept.
- `registerPromptHook('decisions' | 'plan', 'single-slice', ...)`: a `## One scenario` block for single records only. The matching rules are in `guidance/stages/{decisions,plan}.md`.

Add `'gap.open'` to nothing: it must stay out of the visitor `PERMISSIONS` list.

## 2. Pipeline auto-cut (`src/server/pipeline.js`, `standIn`)

A one-scenario record has no later slice, so `--auto` must stop instead of cutting:

```js
import { singleAutoStop } from '../core/single-slice.js';
// in standIn(), replace `cutToFit(ctx, core);` with:
const stop = singleAutoStop(ctx.record, ctx.project.settings);
if (stop) throw new Error(stop);
if (core.briefMode(ctx.record) !== 'single') cutToFit(ctx, core);
```

Until this lands, an over-allowance single record under `--auto` is cut to a thin option or slice 2; the `Exactly one scenario` line then fails on the later slice, so hand-off is still refused.

## 3. Default route for a fix outside the web form (`src/server/http.js` addFeature, `src/server/cli.js new`)

The web form sends `mode` explicitly (fix defaults to `single`). For HTTP and CLI callers that send no `mode`:

```js
import { modeFor } from '../core/single-slice.js';
// http.js addFeature, before createFeature:
const effectiveMode = mode ?? modeFor(size);
// cli.js new: ...(values.size ? { size: values.size, mode: values.mode ?? modeFor(values.size) } : {}),
```

Records created before this keep their path (no `brief.mode` means `standard`).

## 4. Feature summaries (`src/server/http.js:141`)

So the project list shows the `one scenario` tag, the Scope-free progress dots and "Gap in <parent>":

```js
return { id, title, size: record.brief?.size, mode: R.briefMode(record), origin: R.briefOrigin(record), step: stepOf(record), updated };
```

## 5. Browser startup (`src/web/js/app.js`)

```js
import { registerSmallChangesWeb } from './single.js';

registerSmallChangesWeb();
```

It wires `registerSingleSliceCore()`, `registerApi('gaps', ...)` (`api.gaps.list(p, f)`, `api.gaps.open(p, f, body)`) and `registerFrameExtension('single-slice', ...)`: a quiet `One scenario` button in the top bar that opens a drawer with the decision, option prices in the project unit (agent time or days or points), size against the allowance, the single and allowance ready lines, `Check readiness` (goes to Spec) and `Use full feature path`.

Until this lands, `views/project.js` registers it on import, so it works when the person reaches a feature from the project page, but not on a cold load of a feature URL.

## 6. Stylesheet (`src/web/index.html`)

```html
<link rel="stylesheet" href="/web/css/small-changes.css">
```

`project.js`, `single.js` and `backlog/gap.js` link it on demand until then.

## 7. Ready-check jump (`src/web/js/layout/handoff.js`, optional)

```js
registerReadyJump('single-slice', ({ go }) => go('decide'));
```
