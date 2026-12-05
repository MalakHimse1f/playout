# PL-073: A second holding gap can be released past

Bug

## Current behavior

Since PL-018 an order records the one gap that holds it (`heldByGap`). If a second gap is opened with "Hold until settled" while the order is already held, it is not recorded. Releasing the first gap then offers to release the order while the second is still open. An order held by hand never records a later holding gap either, so no gap release prompt appears for it. Found by the PL-018 review, 2026-12-04.

## Desired behavior

An order held by several gaps offers its release only once every holding gap is released, and a gap opened with Hold on an order held by hand is still tied to the hold.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the order keeps a list of its holding gaps, `heldByGaps`; a record from before keeps working from its single `heldByGap`, which moves into the list when another gap joins. A gap opened with Hold on an order held by hand joins the hand hold, which keeps who held it; once every holding gap is released the owner is offered the release, so the hand hold's own reason no longer keeps the prompt back.

## Definition of done

```gherkin
Scenario: Two gaps hold one order
  Given an order is held by two gaps opened with Hold until settled
  When only the first gap is released
  Then the order offers no release and stays held
  When the second gap is released too
  Then the owner is offered the release

Scenario: Gap held on a hand-held order
  Given an order is held by hand
  When a gap is opened on it with Hold until settled and later released
  Then the owner is offered the release
```
