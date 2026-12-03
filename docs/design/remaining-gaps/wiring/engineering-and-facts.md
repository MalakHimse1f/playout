# Wave 4 Wiring: Engineering refs & Assumed facts

Exact registration lines for the Wave 4 integration agent. None of the Wave 1 or shared wiring files were modified in Wave 2.

## 1. Server startup (`src/server/cli.js` and/or `src/server/http.js`)

Call once during server/CLI initialization so core checks/renderers, HTTP routes/operations, and prompt hooks are registered globally:

```js
import { registerEngineeringRefsServer } from './engineering-refs.js';

registerEngineeringRefsServer();
```

What `registerEngineeringRefsServer()` wires:
- `registerReadyCheck('engineering-refs', checkEngineeringReady)` (`src/core/record.js`)
- `registerRenderExtension('engineering-refs', engineeringRenderExtension)` (`src/core/render.js`)
- `registerHttpPackage(engineeringHttpPackage)` (`src/server/http.js`):
  - `GET /api/projects/:p/engineering/templates` (`action: 'template.read'`, owner only)
  - `GET /api/projects/:p/engineering/templates/:id` (`action: 'template.read'`, owner only, registered template ID only)
  - Operations: `flagEngineeringQuestion`, `assignEngineeringRef`, `resolveEngineeringRef`, `raiseEngineeringStop`, `resolveEngineeringStop`
- `registerPromptHook('research', 'engineering-refs', researchEngineeringPromptHook)` (`src/server/prompt.js`)
- `registerPromptHook('build', 'engineering-refs', buildEngineeringPromptHook)` (`src/server/prompt.js`)

For isolated tests without mutating global registries, pass `deps: { packages: [engineeringHttpPackage] }` to `startServer()`.

## 2. Browser startup (`src/web/js/app.js`)

Call once before `boot()` so Spec, Scope, Layout, and Backlog see `engineering-refs` ready checks, `view.engineering`, `api.engineering`, and both ready-check jumps even before Decide mounts:

```js
import { registerEngineeringWeb } from './decide/engineering.js';

registerEngineeringWeb();
```

What `registerEngineeringWeb()` wires:
- `registerEngineeringRefsCore()` (`registerReadyCheck('engineering-refs', ...)` and `registerRenderExtension('engineering-refs', ...)`)
- `registerApi('engineering', ...)` -> `api.engineering.templates(p)` and `api.engineering.template(p, id)`
- `registerDeriveSelector('engineering', ...)` -> `view.engineering` (`refs`, `openHolds`, `exclusions`, `riskHolds`, `factProposals`)
- `registerReadyJump('engineering-refs', ...)` -> opens Decide on the blocked decision/option
- `registerReadyJump('facts', ...)` -> opens Decide directly on the first unconfirmed/assumed fact

## 3. Stylesheet (`src/web/index.html`)

Add beside `decide.css`:

```html
<link rel="stylesheet" href="/web/css/engineering.css">
```

(`engineering.js` also dynamically ensures this stylesheet is linked if loaded before `index.html` is updated.)

## 4. Ready-check jump wiring (`src/web/js/layout/handoff.js`)

In `src/web/js/layout/handoff.js`, update `FIX` and `readyRow` to dispatch registered ready jumps (such as `'facts'` and `'engineering-refs'`) via `jumpForReadyCheck` from `../frame.js`:

```js
import { jumpForReadyCheck } from '../frame.js';

// Add to FIX:
//   'engineering-refs': ['decide', 'Fix in Decide'],

// In readyRow onclick for fix button:
onclick: () => {
  const jumped = jumpForReadyCheck(l.id, { state: ctx.state, go: (step) => ctx.frame.go(step) });
  if (!jumped) ctx.frame.go(fix[0]);
}
```

## 5. Contract notes for Wave 4 integration

- **Core `choose()` enforcement of engineering exclusions:** `resolveEngineeringRef` explicitly reopens any incompatible product choice when an `exclude` effect is recorded, `checkEngineeringReady` blocks hand-off if an excluded option is chosen, and `steps/decide.js` blocks choosing an engineering-excluded option in the browser. Because Wave 2 cannot edit `src/core/record.js`, direct calls to `R.choose()` in Node do not yet consult `engineeringExclusions(record)` on their own. In Wave 4, either consult `optionExcludedByEngineering(record, decisionId, optionId)` inside `whyRuledOut` in `src/core/record.js`, or add a `checkChoose` hook to `POLICY_ADAPTERS`.
- **Assumed-fact confirmation clears `layoutFor` / stale work:** Wave 1's `src/core/record.js` already runs `pruneUnlocked` on `confirmFact` and `deferFact`, and `layoutVersion(record)` hashes slice-1 scenarios. Note that if a fact correction only rewrites `Given` text (without changing chosen option IDs or targets), `specVersion(record)` changes (because `specVersion` hashes `s.given`), whereas `layoutVersion(record)` only hashes `${s.id}/${s.option}`. In Wave 4, consider including `s.given` or `record.facts` answer IDs in `layoutVersion(record)` if a text-only fact correction should also mark an already-drawn layout stale.
- **Backlog engineering stop UI:** Core and HTTP operations `raiseEngineeringStop` and `resolveEngineeringStop` are implemented and tested; Wave 4 (or Backlog pane integration) can bind them to `src/web/js/backlog/pane.js` alongside other Wave 3 backlog actions.
