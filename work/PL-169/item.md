# PL-169: One order file that can't be written stops the whole rebuild

Bug
Category: Serious bugs
Parent: PL-115
Serves: Better tools
Changes: flow order rebuild

## Current behavior

`rebuildOutputs` in `src/server/pipeline.js` ~312 calls the order writer with no catch, so on a fresh checkout one order file that can't be written stops the rebuild for every remaining feature. If a write fails partway (~347), some order files are rewritten and others aren't, and the record of which files Playout wrote isn't saved, so an order later dropped from the plan can stay on disk as if edited by hand. Stale order files carry no mark, so an agent can follow outdated orders without warning. Since PL-115 the review's warning shows the raw system error with the full file path. Found by the PL-115 run and review, 2026-12-05.

## Desired behavior

A failed order write affects only that feature, is shown in plain words, and stale order files are marked as out of date.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): `writeOrders` (pipeline.js), the one writer of order files that an export, a rebuild and a review all go through, catches a failed file system call per order file (a bug rendering an order still throws). The other files are still written or removed, the manifest of what Playout wrote (generated.json) is saved whatever happened, and an order file it could not write keeps the entry it had, so a file Playout wrote is never later taken for a hand edit. A file of an order that left the plan and could not be removed stays in the manifest and is removed by the next write.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): stale order files are not marked inside the file, since a file Playout cannot write cannot take a mark either. Playout keeps the files it could not write, with the system's error code, in `orders-out-of-date.json` beside the manifest on this Mac (never in the repository), and clears an entry when a write succeeds. The mark is shown where an agent is handed an order: the copied text for an out-of-date order carries the order itself and says "Its file, <path>, is out of date: Playout could not write it again, so do not follow that file." instead of pointing at the file. Playout's own build agents already get each order from the record, never from the file. The feature shows it on the Spec's Files ("1 work order out of date. form.md was not written again. A folder has the name the file needs. ...", and "out of date" beside the file in the list) and on the work order's sheet in the Backlog ("Out of date. Playout could not write it again. ..."), and an export's message says how many order files are out of date. An ignored marker file in out/orders/ was left out: it would fail in a folder that cannot be written and show as a work order in the file lists.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the plain words for a failed write live in `src/core/legible.js` (`writeFailureWords`, moved from store.js, where Decide's view note uses them), with "a folder has the name the file needs" added for a folder where the file should be, said the same on every system (Windows reports it as EPERM). The review saves `orders: { ok: false, files, why }` with file names only, and its warning reads "<file> was not written again. <Why>. Export again to update it." A result an older Playout saved carries only the system's message, so the warning shows "The orders were not written again. Export again to update them." without it.

## Definition of done

```gherkin
Scenario: Rebuild continues past a failed order
  Given two features with exported orders
  When the rebuild can't write the first feature's order file
  Then the second feature's orders are still rebuilt
  And the first feature shows that its orders are out of date
```
