# Wave 2 · Profile — Integration Wiring

Exact wiring lines for the Wave 4 integration agent. Wave 2 Profile did not edit any Wave 1 or shared wiring files.

## 1. Server bootstrap (`src/server/http.js` or `bin/playout.js`)

Register the HTTP routes, `onAccept` transactional hook, core ready check, render extension, prompt hooks, and CLI commands once at startup:

```js
import { registerProfilePackage } from './profile-http.js';

registerProfilePackage();
```

Or register pieces individually if the integration owner prefers explicit per-file registration:

### `src/server/http.js`
```js
import { createProfilePackage } from './profile-http.js';
registerHttpPackage(createProfilePackage());
```

### `src/server/prompt.js`
```js
import { registerProfilePromptHooks } from './profile-http.js';
registerProfilePromptHooks();
```

### `src/server/cli.js`
```js
import { registerProfileCliCommands } from './profile-http.js';
registerProfileCliCommands();
```

### `src/core/record.js` and `src/core/render.js`
```js
import { profileReadyCheck, profileRenderExtension } from './profile.js';
registerReadyCheck('profile', profileReadyCheck);
registerRenderExtension('profile', profileRenderExtension);
```

## 2. Web stylesheet (`src/web/index.html`)

Add beside `settings.css`:
```html
<link rel="stylesheet" href="/web/css/profile.css">
```

## 3. Web API & derived state (`src/web/js/app.js` or `src/web/js/settings/page.js`)

Call once at app boot (safe to call idempotently):
```js
import { registerProfileApi, registerProfileSelectors } from './settings/profile.js';

registerProfileApi();
registerProfileSelectors();
```

## 4. Settings page (`src/web/js/settings/page.js`)

1. Import `profileSection`:
```js
import { profileSection } from './profile.js';
```

2. Add to `GROUPS` under `'The product'`:
```js
{ name: 'The product', items: [['about', 'About'], ['profile', 'Project profile', '.playout/profile/'], ['product', 'What it is', 'PROJECT.md'], ['platforms', 'Where it ships']] },
```

3. Add `profileSection(ctx)` to `built.sections`:
```js
built.sections = [aboutSection(ctx), profileSection(ctx), product, platformsSection(ctx), team, allowanceSection(ctx), playbookSection(ctx), agentsSection(ctx), checksSection(ctx), kitsSection(ctx)];
```

4. In `syncAll()`, keep `'profile'` interactive for joined visitors (just like `'kits'`), because visitors can inspect the catalog, answer the five questions as suggestions, and propose corrections while owner-only actions remain gated inside `profileSection` and on the server:
```js
if (s.body && s.id !== 'kits' && s.id !== 'profile') s.body.disabled = ro;
```

## 5. Accept slice (`src/web/js/layout/handoff.js`)

1. Import `acceptSliceDialog`:
```js
import { acceptSliceDialog } from '../settings/profile.js';
```

2. Replace `confirmAccept(actions, view)` body (or route through `acceptSliceDialog`) so accepting a slice lists used assumptions with **Confirm** or **Correct** per row plus named confirmer:
```js
export async function confirmAccept(actions, view, ctx = {}) {
  const reply = await acceptSliceDialog(ctx, {
    view,
    onDone: () => actions.refreshFeature(),
  });
  return Boolean(reply);
}
```

3. In `handoffSection(view, seat)`, when `record.profilePendingCorrection?.status === 'pending'`, display the waiting state on the hand-off:
```js
if (record.profilePendingCorrection?.status === 'pending') {
  parts.push(
    h('h4', 'Waiting for profile correction'),
    h('p', `${record.profilePendingCorrection.by} proposed a profile correction during acceptance. Owner engineering must apply proposal ${record.profilePendingCorrection.proposalId} in Settings -> Project profile before release.`),
  );
}
```

## 6. Project detail (`src/server/http.js` -> `projectDetail`) — optional convenience

If `projectDetail` attaches `profileRef: readCurrentPointer(dir) ? { v: 1, digest: pointer.digest, route: pointer.route, footingLine: pointer.footingLine, capturedAt: pointer.updatedAt, used: {} } : null` on `project.settings`, then `R.handOff(record, who, project.settings)` automatically snapshots the current project profile digest even on features that did not yet call `POST /api/projects/:p/profile/adopt`.

## 7. Contract notes

- All Wave 1 frozen seams in `CONTRACTS.md` worked as specified with zero edits to Wave 1 files:
  - `registerHttpPackage` routes + `onAccept` hook
  - `commitTransaction` & `recoverTransactions` for atomic profile revision + feature record + request receipt commits
  - `resolveSafePath` for separate-root repository export
  - `registerReadyCheck`, `registerRenderExtension`, `registerPromptHook`, `registerCliCommand`, `registerApi`, `registerDeriveSelector`
- One minor note for Wave 4: `src/server/http.js` `checkBaseAndRequest` is passed in `packageHelpers`, and `onAccept` hooks run before `operate(...)`. When `args` is empty and no pending profile correction exists, `profile`'s `onAccept` returns `null` so built-in `R.accept` handles plain acceptance unchanged.
