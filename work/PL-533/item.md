# PL-533: Scope's slice size and the Backlog step's total for the same slice disagree about threefold with nothing explaining it

Bug
Category: Moderate bugs
Parent: PL-528
Serves: Better tools
Changes: Backlog/item list

## Current behavior

Found by the PL-528 run and review (2026-12-06). For the same slice, Scope shows a size of about 37 min while the plan on the Backlog step totals 101 min, about three times as much, and neither screen says why the two differ.

## Desired behavior

The two figures for one slice agree, or the Backlog step says what the plan adds on top of the Scope size (for example review and fix rounds), so the person can see why they differ.

## Definition of done

```gherkin
Scenario: The slice size and the plan's total can be reconciled
  Given a slice that Scope sizes at about 37 min
  When the person opens the feature's Backlog step
  Then the plan's total for that slice matches the Scope size
  Or the step says what makes up the difference
```
