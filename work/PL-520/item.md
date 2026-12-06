# PL-520: After a restart, Agent activity lists an autopilot run Playout marked stopped

Enhancement
Category: Enhancements
Parent: PL-396
Serves: Better tools
Changes: Top bar/Agent activity

## Desired behavior

Found by the PL-396 run and review (2026-12-06). After a restart, an autopilot run that Playout marked stopped shows its note only on the Brief card; Agent activity lists nothing. It could list the run under Recently, so people who look there learn what happened to it.

```gherkin
Scenario: A run marked stopped on start is listed
  Given an autopilot run was going when Playout stopped
  When Playout starts and the person opens Agent activity
  Then the run is listed under Recently as stopped
```

## Desired user experience and UI

After a restart, Agent activity lists the run under Recently, named "Drawing concepts" with its feature, and the line "Stopped: Playout stopped while this run was going. No concepts were kept." (or "The concepts on the canvas are kept."). Open goes to the Brief, Run again starts a fresh run for the owner, and Dismiss removes the row. With nothing working, "No agents are working." stays above it. See wireframe.html.

## Definition of done

```gherkin
Scenario: The stopped run is listed with its note
  Given an autopilot run was going when Playout stopped and no concepts were kept
  When Playout starts and the person opens Agent activity
  Then under Recently a "Drawing concepts" row says "Playout stopped while this run was going. No concepts were kept."

Scenario: Dismiss removes the row
  Given the stopped run is listed under Recently
  When the person chooses Dismiss on its row
  Then the row is no longer listed
```
