# PL-470: A failed change or Make a demo shows the owner the agent's check text with an internal after repair: prefix

Bug
Category: UI/UX
Parent: PL-210
Serves: Better tools
Changes: Concepts canvas/concept actions

## Current behavior

Found by the PL-210 run and review (2026-12-06). When a change or Make a demo fails its checks, the failure note shows the owner the text meant for the agent, with an internal "after repair:" prefix, for example `after repair: taps[0].el: screen "ledger" has no data-el ...` or "remove what sets it (a script, an on... attribute)".

## Desired behavior

The failure note tells the owner in plain words what failed and what to ask for next, without the prefix or the agent's field names.

## Definition of done

```gherkin
Scenario: Make a demo fails its checks
  Given Make a demo whose repaired reply still taps an element the ledger screen does not have
  When the run fails
  Then the note says the demo could not be built because the ledger screen lacks a tapped part
  And the note does not contain "after repair:" or "taps[0]"
```
