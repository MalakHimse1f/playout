# PL-138: Wrong-line reports can't name a visual direction line

Bug
Category: Serious bugs
Parent: PL-086
Serves: Better tools
Changes: flow outside reports

## Current behavior

Since PL-086 order files for outside agents carry a Visual direction section, but report matching (`src/core/reports.js` ~69) builds its line list without those lines. A report about a wrong token matches no line ("no line of the order is like it"). Found by the PL-086 run and review, 2026-12-05.

## Desired behavior

A report about a visual direction line matches that line and is routed to the Visual step, or the order tells agents those lines can't be reported.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): token lines can be reported, not ruled out. The lines a report is matched against come from the order file itself: after the lines Playout keeps for the order, every line `renderOrder` prints is listed, so a section added to the order later can be reported the day it is added. Matching renders the order without the project's own settings (the frozen hand-off policy still applies); a line those settings change, such as a capability or profile section, matches only by likeness.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a token line has no drawing or decision to comment on, so its report card on the order says "Product changes the visual direction in the Visual step" and offers "Open the Visual step" beside "Keep the line". The Visual step shows open token line reports beside the accepted direction, where product accepts another direction or keeps the line with a reason. Once another direction is accepted, the report's line is gone and it is kept or dismissed like any report whose line changed. While the slice is handed off its direction is frozen (PL-086), so both cards say so instead: keep the line with a reason, or accept another direction in the next slice (review of PL-138).

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the other sections matching missed are routed by where they come from. A screen line as printed (and a scenario drawing or existing screen evidence line naming one of the order's screens) goes to that screen's drawing. A state as printed, the note with the choice, and an option the decision set aside under "Do not build" go to the decision. Every other line Playout writes from the rest of the spec ("Build this in", the screens and parts intros, Changed since, Still open, Answered, extension sections) is matched and shown under its section with only "Keep the line", and says to change it where it comes from.

## Definition of done

```gherkin
Scenario: Agent reports a wrong token
  Given an order lists the accepted visual direction's tokens
  When an outside agent reports one token line as wrong
  Then the report is matched to that line and shown for the Visual step
```
