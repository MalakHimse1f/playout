# PL-269: A work order's hand-off quotes an earlier slice's build of the same order

Bug
Category: Moderate bugs
Parent: PL-258
Serves: Better tools
Changes: flow agent hand-off

## Current behavior

Found by the PL-258 run and review (2026-12-05). The hand-off's "Last build in Playout" line reads `builds.json` without filtering by slice, so when an order id comes back in slice 2 it quotes slice 1's build. The Backlog already filters this in `buildsFor`.

## Desired behavior

The hand-off quotes only the current slice's builds, through the same slice filter the Backlog uses.

## Definition of done

```gherkin
Scenario: Same order id in slice 2
  Given order O-1 was built in slice 1
  And slice 2 has an order O-1 that is not built
  When the owner copies O-1's hand-off
  Then it has no Last build in Playout line
```
