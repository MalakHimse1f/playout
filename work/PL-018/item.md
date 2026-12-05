# PL-018: A different gap can release a held work order

Bug

## Current behavior

Backlog offers Release when any gap child on the order is released, even if a different child originally blocked the order.

## Desired behavior

Tie the release to the specific gap that caused the hold.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): opening a blocking gap stores the gap's id on the held order (`heldByGap`), and the gap section offers "Release" only once that gap is released. A hold with no stored gap (a manual hold, or a gap hold made before this fix) gets no gap-driven Release prompt; the order's own Release button still frees it. The blocking gap's row also reads "holds <order>".

## Definition of done

```gherkin
Scenario: Another gap is released first
  Given a work order is blocked by one gap and has another gap that did not block it
  When the unrelated gap is released
  Then the order stays held and its dependents still wait

Scenario: Blocking gap is released
  Given the gap that holds the order is released
  When the owner opens the order
  Then the owner can release its hold and unrelated orders retain their state
```
