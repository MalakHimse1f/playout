# PL-425: Settings saves made only on the server still refuse an open draft

Bug
Category: Moderate bugs
Parent: PL-157
Serves: Better tools
Changes: flow settings transactions

## Current behavior

Found by the PL-157 run and review (2026-12-06). Since PL-157 the page records its own playout.json saves so an open draft carries its edits over. Settings writes made only on the server (kit preset or overlay apply, the backlog folder link, playbook saves, and playbook.js's direct save, which still names the settings revision) aren't recorded as Playout's own, so they still refuse an open draft with unsaved edits.

## Desired behavior

Every playout.json save Playout makes, on the page or the server, is known to the open draft as its own.

## Definition of done

```gherkin
Scenario: Apply a kit preset with a draft open
  Given a settings draft has unsaved edits
  When Playout applies a kit preset on the server
  Then the draft keeps its edits and can still be saved
```
