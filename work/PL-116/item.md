# PL-116: Out-of-date Ground: pricing runs first and the card still shows done

Bug

## Current behavior

In a range run (src/server/pipeline.js:217) own-words answers are priced, an agent call, before out-of-date Ground is redone and before the waiting check, while priceOwnFirst does Ground first. The Brief run card also keeps its done tick while it says Ground is out of date. Found by the PL-066 run and review, 2026-12-05.

## Desired behavior

Range and single runs redo out-of-date Ground before pricing, and only when not waiting for people; the Brief card shows out of date instead of done.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): one shared step (ground again, then price) runs before every stage of a range, after the waiting check and before the --auto stand-in, and also before the stand-in answers the stage after a range's last one. A stage the playbook skips still gets that step when the run goes past it, since the stand-in may weigh the slice there. The Brief card gets its own "stale" look: dashed border, no tick.

## Definition of done

```gherkin
Scenario: Ground redone before pricing in a range
  Given a feature whose Ground is out of date and an own-words answer to price
  When a range run starts that is not waiting for people
  Then Ground runs before the pricing call
  And the Brief card shows Ground as out of date, not done, until then
```
