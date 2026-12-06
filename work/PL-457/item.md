# PL-457: Two Playouts on one project, or a git pull, can still mix a concept during a change or Make a demo

Bug
Category: Moderate bugs
Parent: PL-397
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-397 run and review (2026-12-06). The rule that only one job runs per feature lives in each Playout's memory. Two Playouts open on the same project folder on different ports can run a change and Make a demo on one concept at once, and a git pull while either runs can replace the screens under it. Nothing checks that the screens are still the ones the step started from, so a demo can be built from screens that are no longer there.

## Desired behavior

A change, an Undo or Make a demo that finds its concept's screens changed since it started does not swap in, and says the concept changed while it ran. A step started from a second Playout while the first runs one on the same feature is refused in the same plain words as in one Playout.

## Definition of done

```gherkin
Scenario: Screens change while Make a demo runs
  Given Make a demo is building concept 1
  When concept 1's screens change outside this Playout before it finishes
  Then the demo is not swapped in
  And Playout says concept 1 changed while the demo was built
```
