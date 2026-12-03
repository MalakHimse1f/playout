# Wave 2 · Pricing integration wiring

Exact wiring lines for the Wave 4 integration pass. Wave 2 Pricing owns:
- `src/core/pricing.js`
- `src/server/pricing.js`
- `src/server/settings-log.js`
- `src/web/js/settings/allowance.js`
- `src/web/js/settings/history.js`
- `src/web/css/pricing.css`

All routes, record operations, settings validators, client API methods, derive selectors, and UI widgets are exported and self-contained.

---

## 1. Server registration (`src/server/http.js` or `bin/playout.js`)

Register the pricing HTTP package once at server startup (adds `GET /api/projects/:p/pricing/examples`, `POST /api/projects/:p/pricing/import`, `recordActual` op, `refreshEstimate` op, and the `pricing-scale` settings validator):

```js
import { registerPricingPackage } from '../server/pricing.js';

registerPricingPackage();
```

For isolated test servers, pass `deps: { packages: [createPricingPackage()] }` to `startServer()`.

---

## 2. Core option cost resolution (`src/core/record.js`)

In `costOf(record, decision, option, inForce)` (around line 478), honor frozen pricing-evidence snapshots (`record.pricing?.options?.[key]`) while keeping direct engineering re-pricing (`record.prices[key]`) highest priority:

```js
function costOf(record, decision, option, inForce) {
  const key = priceKey(decision.id, option.id);
  const frozen = record.pricing?.options?.[key];
  const fallback = frozen ? { ...option.cost, n: frozen.n, lo: frozen.lo, hi: frozen.hi, basis: frozen.basis } : option.cost;
  const base = corrected(record, key, fallback);
  const add = sum(inForce
    .filter((e) => e.t === 'cost' && e.d === decision.id && e.o === option.id && e.source.id !== decision.id)
    .map((e) => e.add));
  const shift = (n) => Math.max(0, round(n + add));
  return { ...base, n: shift(base.n), lo: shift(base.lo), hi: shift(base.hi) };
}
```

---

## 3. Core exports (`src/core/render.js`)

When rendering allowance totals in `renderSpec`, `renderBacklog`, and `renderBrief`, import `scaleSummaryFor` from `./pricing.js`:

```js
import { scaleSummaryFor } from './pricing.js';
```

Replace plain `${size.slice1} of ${size.allowance} ${size.unit}` headers with:

```js
const scaled = scaleSummaryFor(record, project);
const allowanceLine = scaled.scale ? `${scaled.summaryLabel} (${scaled.focusDetail})` : scaled.numericDetail;
```

Old hand-offs without a frozen scale have `scaled.scale === null`, so their exports remain byte-identical.

---

## 4. Decisions prompt context (`src/server/prompt.js` / `guidance/stages/decisions.md`)

When building the `decisions` stage prompt, include the declared scale (when configured) and instruct the model to populate the optional `cost.signature` (`WorkSignature`: `work`, `component`, `newInfra`, `targetFamilies`, `customLayouts`, `newFilesBand`) already defined in `src/core/shapes.js`:

```js
import { formatScaleMapping } from '../core/pricing.js';

const scale = project.settings.playbook?.scale;
if (scale) {
  extraLines.push(`Declared size scale (${scale.id} rev ${scale.rev}): ${formatScaleMapping(scale, project.settings.unit ?? 'points')}.`);
}
```

---

## 5. Web stylesheet (`src/web/index.html`)

Add beside `settings.css` (note: `allowance.js` and `history.js` also inject it idempotently if missing):

```html
<link rel="stylesheet" href="/web/css/pricing.css">
```

---

## 6. Web API & derive selector boot (`src/web/js/app.js`)

Ensure `api.pricing` and `view.pricing` are registered on initial boot even before a user visits Settings:

```js
import { registerPricingWeb } from './settings/allowance.js';

registerPricingWeb();
```

---

## 7. Settings draft model & history labels (`src/web/js/settings/model.js`, `src/web/js/settings/history-words.js`)

In `src/web/js/settings/model.js`, add the scale field to `fields(base, draft)`:

```js
import { formatScaleMapping } from '/core/pricing.js';

// inside fields(base, draft):
{ sec: 'allowance', path: ['playbook', 'scale'], label: 'Size scale', say: (v, _c, s) => (v ? formatScaleMapping(v, s.unit ?? 'points') : 'Numeric only') },
```

In `src/web/js/settings/history-words.js`, add to `EXACT_LABELS`:

```js
'/playbook/scale': 'size scale',
```

---

## 8. Feature screens: top bar, Scope, Decide, Spec, Backlog

### Top bar / Scope / Spec ready check (`src/web/js/frame.js`, `src/web/js/steps/scope.js`, `src/web/js/steps/spec.js`)

Mount the accessible scale badge wherever slice totals are shown (`M of L` with numeric total and scale legend on focus/hover):

```js
import { scaleBadge } from '../settings/allowance.js';

// e.g. in top bar / Scope header / ready check allowance line:
scaleBadge({ record: view.record, settings: project.settings })
```

### Decide option inspector (`src/web/js/steps/decide.js`)

Mount the Pattern C price inspector (shows frozen price, work signature, confidence, direct re-pricing attribution, comparable examples, and inline **Refresh estimate** before/after):

```js
import { priceInspectorBlock } from '../settings/allowance.js';

// inside the selected option inspector:
priceInspectorBlock({
  projectId: project.id,
  featureId: feature.id,
  record: view.record,
  decision,
  option,
  settings: project.settings,
  me,
  onUpdated: () => actions.openFeature(project.id, feature.id, { quiet: true }),
})
```

### Backlog released slice or work order (`src/web/js/backlog/pane.js`)

When `record.handoff` is present and `me?.owner && ['engineering', 'lead'].includes(me.seat)`, show **Record actual** (or **Correct actual** when an active actual exists):

```js
import { actualsFor } from '/core/record.js';
import { recordActualDialog } from '../settings/allowance.js';

const activeActual = actualsFor(record, record.handoff.version).find((a) => (a.orderId ?? null) === (orderId ?? null)) ?? null;
h('button.btn.sm', {
  type: 'button',
  onclick: () => recordActualDialog({
    projectId: project.id,
    featureId: record.id,
    featureTitle: record.title,
    record,
    orderId: orderId ?? null,
    existing: activeActual,
    onSaved: () => actions.openFeature(project.id, record.id, { quiet: true }),
  }),
}, activeActual ? 'Correct actual' : 'Record actual');
```

When `record.handoff` is absent or no actual is recorded yet, display `Actual not recorded`.

---

## 9. Contract notes

- `src/server/store.js:ledgerRelPath` only permits `'project'` or `'feature:<id>'` scopes; `POST /api/projects/:p/pricing/import` uses `scope: 'project'` with `op: 'pricing-import'` and commits atomically via `commitTransaction`.
- `src/server/settings-log.js` now exports `readImportedOutcomes(dir)` and `previewOutcomesWithImport(dir, extraImported, { now })` and supports an optional `now` parameter on `readSettingsHistory(dir, { before, allowanceOnly, entry, now })`.
- `src/server/settings-log.js:allowanceValue` appends `scaleId`/`scaleRev` only when `settings.playbook?.scale` is present, so legacy projects without scales keep their exact prior shape.
