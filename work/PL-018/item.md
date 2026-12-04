# PL-018: A different gap can release a held work order

Bug

## Current behavior

Backlog offers Release when any gap child on the order is released, even if a different child originally blocked the order.

## Desired behavior

Tie the release to the specific gap that caused the hold.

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
