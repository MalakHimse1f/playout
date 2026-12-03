# Wave 2 · Kits: Integration Wiring and Contracts

Package: Device, surface, and rule preset kits (`DESIGN.md` section F, `SPEC.md` 8.4).
Status: Implemented and verified against frozen Wave 1 contracts and Wave 2 Playbook policy contracts.

---

## 1. Server Wiring (`src/server/http.js` or server bootstrap)

Register the Kits HTTP package once at server startup (or pass via `startServer({ deps: { packages: [createKitsHttpPackage()] } })`):

```js
import { registerHttpPackage } from './http.js';
import { createKitsHttpPackage } from './component-kits.js';

registerHttpPackage(createKitsHttpPackage());
```

What `createKitsHttpPackage()` registers:
- **Routes (`priority: 'before'`, ahead of `/api/projects/:p/kits/:k`)**:
  - `GET /api/projects/:p/kits/by-kind/:kind` (`action: 'read'`, `readProjection: true`)
  - `GET /api/projects/:p/kits/by-kind/:kind/:id` (`action: 'read'`, `readProjection: true`, supports `?retry=1`, `?download=1`, `?feature=<id>`)
  - `POST /api/projects/:p/kits/by-kind/:kind/:id/review` (`action: 'kit.write'`)
  - `POST /api/projects/:p/kits/by-kind/:kind/:id/trial` (`action: 'kit.write'`)
  - `POST /api/projects/:p/kits/by-kind/:kind/:id/apply` (`action: 'kit.write'`)
  - `GET /api/projects/:p/kits/by-kind/:kind/:id/threads` (`action: 'read'`, `readProjection: true`)
  - `POST /api/projects/:p/kits/by-kind/:kind/:id/threads` (`action: 'op'`, visitor suggestions never run jobs)
  - `POST /api/projects/:p/kits/by-kind/:kind/:id/threads/:t` (`action: 'op'`, visitor suggest/reply only; owner accept/withdraw)
- **Kit proposers (`POST /api/projects/:p/kits { kind, ... }`)**:
  - `devices`, `surfaces`, `presets` (untyped requests continue to resolve `components`)
- **Kit catalog (`GET /api/kits`)**:
  - `surfaces`: built-in surface kits (`ios-widgets`, `ios-live-activities`)
  - `presets`: built-in rule presets (`sprint`, `continuous`, `fixed-appetite`)
- **Settings validator (`settingsValidators`)**:
  - `kit-overlays`: refuses saving unapproved or missing `kitOverlays` entries in `playout.json`

### Layout, Prompt, and Export Resolution Helpers (`src/server/component-kits.js`)

Wave 3 (Ask and Layout) and Wave 4 (Integration) can resolve active project/feature kits across all four kinds with:

```js
import { resolveKitByKind, staleDraftsForKind } from './component-kits.js';

// Resolves active trial -> frozen handoff snapshot / feature pin -> approved overlay -> built-in
const device = resolveKitByKind(project, 'devices', targetId, record);
const surface = resolveKitByKind(project, 'surfaces', surfaceTargetId, record);
const preset = resolveKitByKind(project, 'presets', presetId, record);
```

---

## 2. Declarative Device Kit & Surface Renderer APIs (Pure ESM)

- **Device Viewer (`kits/devices/devices.js`)**:
  - Preserves the entire existing `DV` API (`version`, `EM`, `targets`, `state`, `size`, `viewport`, `render`, `setState`).
  - Added declarative helpers:
    - `DV.buildTarget(deviceKit)` -> compiled DV target (`slab`, `fold`, or `win`)
    - `DV.renderKit(deviceKit, stateId, fill, opts)` -> renders any declarative kit without mutating global `DV`
    - `DV.setKitState(el, deviceKit, stateId, fill, opts)` -> animates/morphs a declarative kit in place
    - `DV.sizeForKit(deviceKit, stateId, opts)` and `DV.viewportForKit(deviceKit, stateId)`
    - `DV.registerOverlay(targetId, deviceKit)` and `DV.clearOverlay(targetId?)` (client-side overlay registration for target picker / Layout / preview)
    - `DV.builtIns` -> immutable list of shipped targets
- **Surface Renderer (`kits/surfaces/render.js`)**:
  - `renderSurfaceForm(kit, formId, { state, scale, guides, width, height, thumbnail })` -> lo-fi monochrome HTML frame
  - `surfaceBounds(kit, form, { width, height })` -> `{ w, h, minW, maxW, minH, maxH, resizable }`

---

## 3. Web Wiring (`src/web/index.html`, `src/web/js/settings/page.js`)

1. **`src/web/index.html`** (add after `settings.css`; `kit-review.js` also auto-injects this link until Wave 4 adds it):
```html
<link rel="stylesheet" href="/web/css/kit-kinds.css">
```

2. **`src/web/js/settings/page.js`** (wire `askKit` and `showKit` to accept an optional `kind`, and call `registerKitsWeb()` on boot if needed outside Settings):
```js
import { createKitByKindDialog, registerKitsWeb } from './kit-review.js';

registerKitsWeb();

// inside ctx:
askKit(id, kind = 'components') {
  createKitByKindDialog(ctx, { kind, previous: id ?? null, onDone: (k, kitId) => ctx.showKit(kitId, k) });
},
showKit(id, kind = 'components') {
  const kits = built.sections.find((s) => s.id === 'kits');
  kits.show(id, kind);
  ctx.go('kits');
},
```

3. **Wave 3 Ask drawer ("Request surface kit")**:
```js
import { createKitByKindDialog } from './settings/kit-review.js';

// Owner only:
createKitByKindDialog(ctx, { kind: 'surfaces', onDone: (k, id) => ctx.showKit?.(id, k) });
```

4. **Registered Wave 1 Web Seams** (done automatically on import of `src/web/js/settings/kit-review.js` via `registerKitsWeb()`):
   - `api.kitsByKind`: `{ list, revision, download, propose, review, trial, apply, threads, openThread, threadAction }`
   - `view.kits` (from `registerDeriveSelector('kits', ...)`): `{ digests, trials, hasActiveTrial }`

---

## 4. Contract Notes for Wave 4 Integration

1. **`GET /api/kits` for project-scoped custom device overlays**: `GET /api/kits` is project-agnostic (`http.js:1106`), so it merges built-in `surfaces` and `presets` via `kitCatalog`. Project-scoped approved device overlays live under `GET /api/projects/:p/kits/by-kind/devices` (and `project.settings.kitOverlays.devices`). In Wave 4, `settings/platforms.js` and `steps/common.js` (`targets()`) should merge `project.settings.kitOverlays.devices` alongside `ctx.kits().devices` and call `DV.registerOverlay(targetId, overlayKit)` when rendering an overlaid target in Layout/Spec/Export.
2. **Feature record snapshot on hand-off**: Wave 1 `kitDigests(record, project)` already reads `record.kitPins` and `project.kitPins`, and `handOff` already blocks `R.activeKitTrials(record)`. In Wave 4, `createFeature` / `handOff` should mirror active `project.settings.kitOverlays` digests into `record.kitPins` (and `handoff.snapshot.kits`) so every released feature freezes exact device/surface/preset digests automatically.
