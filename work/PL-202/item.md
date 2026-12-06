# PL-202: Undo for a concept change disappears with its toast

Bug
Category: Serious bugs
Parent: PL-184
Serves: Better tools
Changes: Ask/change log

## Current behavior

After a concept change from Ask (PL-184), Undo lives only in the "Concept updated" toast, which lasts about 10 seconds; twice in the real run it was gone before Undo could be pressed. Undo also goes back one step only, and the Ask log heading reads "Asked about this" over change entries too. Found by the PL-184 run and review, 2026-12-05.

## Desired behavior

Undo stays reachable from the change's entry in Ask until another change lands, and the log heading fits both changes and questions.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): which change can be undone is read from the server only. A change writes `previous/change.json` ({ job, change, at }) beside the revision before; each concept in GET …/concepts carries it as `undo`, and the canvas's toast and Ask's entry both offer Undo only while `undo.job` is that change's job. Undo sends the job and the server refuses (409) an Undo for any other change, so an old toast or entry can never undo a newer change.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): Undo stays one step back, the latest change only, as `previous/` keeps one revision. An entry for an older change says it changed the concept and offers no Undo; an undone change says "Undone. <concept> is back as it was."

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): when this visit has no entry for the latest change (made in another tab, or the tab was closed), Ask on that concept shows one with the change's words and Undo, so Undo is reachable wherever the person opens Ask. Only the owner, who makes changes, sees Undo.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): on a concept the log heading reads "Changes and questions"; elsewhere it stays "Asked about this". The toast keeps its 8 seconds and offers Undo once the concept has been read again.

Decided 2026-12-06 by the reviewer for Lane (Lane may change it): one Undo on screen. When the change lands while Ask is open on that concept and its entry shows Undo, the toast says what changed without an Undo of its own; with Ask closed or on another concept, the toast offers it as before.

## Definition of done

```gherkin
Scenario: Undo after the toast
  Given I changed a concept from Ask and the toast has gone
  When I open Ask on that concept
  Then the change's entry offers Undo
```
