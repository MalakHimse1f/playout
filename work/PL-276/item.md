# PL-276: Redraw and arrangement answers have no size limit

Bug
Category: Moderate bugs
Parent: PL-129
Serves: Better tools
Changes: flow layout check

## Current behavior

Found by the PL-129 review (2026-12-05). Agent answers for redraws and alternative arrangements have no size cap. PL-129 made problem keys linear, but some layout checks compare every node against every part, so a very large answer can still hold the server for seconds.

## Desired behavior

An answer over a set size is refused with a plain sentence before any check runs.

## Definition of done

```gherkin
Scenario: A huge redraw
  Given an agent answers a redraw with 50,000 nodes
  When the server receives it
  Then it refuses it at once with a sentence saying the answer is too large
  And the layout checks do not run
```
