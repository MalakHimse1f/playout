# Third-party notices

## Packages

Only the Grok Build harness uses these. `npm install` fetches them; Playout does not ship them.

- `@cursor/sdk` 1.5.3, under Cursor's own license (`LICENSE.md` inside the package). It brings its own packages, among them `@statsig/js-client`.
- `zod` 4.6.7, MIT license.

## T3 Code

Playout's harness catalog and agent picker are derived from the T3 Code source code. Playout is unofficial. It is not
affiliated with, endorsed by or maintained by T3 Tools, Inc. Playout does not use the T3 Code name, wordmark, logos or
icons in its interface. The name appears only here and in source comments, as factual attribution.

Source: https://github.com/pingdotgg/t3code, commit `7b7ca65f9a02b63df912168cea04c5a5f4d055c1` (origin/main, T3 Code
0.1.13), read from a local checkout. Where the local checkout differed, the upstream file was used.

| Playout file | Taken from (T3 Code path) | How |
| --- | --- | --- |
| `src/server/runner/t3/model-manifest.json` | `apps/server/src/provider/model-manifest.json` | Copied unchanged. |
| `src/server/runner/t3/semver.js` | `packages/shared/src/semver.ts` (`satisfiesSemverRange`) | Ported to plain JavaScript; same behavior. |
| `src/server/runner/t3/manifest.js` | `apps/server/src/provider/ModelManifest.ts` (`resolveProviderCatalog`), `apps/server/src/provider/providerCompatibility.ts` (`resolveProviderCompatibility`) | Ported to plain JavaScript without Effect. Messages reworded for Playout. The remote manifest fetch is left out on purpose. |
| `src/server/runner/t3/drivers.js` | `apps/server/src/provider/builtInDrivers.ts` (`BUILT_IN_DRIVERS`), `packages/contracts/src/model.ts` (display names, default models), `packages/contracts/src/settings.ts` and `packages/provider-*/src/settings.ts` (binary names), `packages/provider-kiro/src/server/acpSupport.ts` and `packages/provider-fx/src/server/acpSupport.ts` (ACP launch arguments) | Data restated as one list. |
| `src/server/runner/adapters/opencode.js` | `packages/provider-opencode/src/server/OpenCodeRuntime.ts`, `textGeneration.ts`, `v2/OpenCode2Client.ts`, `v2/textGeneration.ts` | Ported the owned loopback server and the two prompt transports to Node HTTP. |
| `src/server/runner/adapters/pi.js` | `packages/provider-pi/src/server/rpc.ts`, `mcpInjection.ts`, `modelCapabilities.ts`, `textGeneration.ts`, `usage.ts` | Ported the JSONL RPC client and ephemeral `--no-tools`/`--no-extensions`/`--offline` launch. |
| `src/server/runner/adapters/muse.js` | `packages/provider-muse/src/server/sdk.ts`, `protocol.ts`, `modelCatalog.ts`, `textGeneration.ts`, `usage.ts` | Ported the MSP JSON-RPC 2.0 stdio client and `--disable-shell`/`--disable-write` headless turn flow without `@muse-code/sdk`. |
| `src/server/runner/adapters/cursor.js`, `cursor-worker.js` | `packages/provider-cursor/src/server/CursorAgentSdkProcessRunner.ts`, `CursorAgentSdkWorker.ts`, `CursorAgentSdkWorkerProtocol.ts`, `CursorSdk.ts`, `sdk.ts`, `sdkModel.ts`, `textGeneration.ts` | Ported the isolated Node SDK worker, NDJSON worker protocol and headless `textGenerate` flow (`@cursor/sdk` 1.5.3). |
| `src/web/js/assist/agent.js` | `apps/web/src/components/chat/ProviderModelPicker.tsx`, `ModelPickerContent.tsx`, `ModelPickerSidebar.tsx`, `ModelListRow.tsx`, `ComposerModelEffort.tsx` | Same structure and keyboard behavior (harness sidebar, model search, legacy models behind "Show more", effort column), rebuilt in Playout's plain DOM style. No code or assets copied. |

```
MIT License

Copyright (c) 2026 T3 Tools Inc.

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```
