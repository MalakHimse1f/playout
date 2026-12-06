# PL-394: A stop in a gap of a gap citing a grandparent reference by its bare id is routed to the wrong owner

Bug
Category: Minor bugs
Parent: PL-177
Serves: Better tools
Changes: flow engineering stop

## Current behavior

Found by the PL-177 run and review (2026-12-06). Since PL-177 a gap of a gap keeps a reference's first id (`<grandparent>:eng-N`). A stop that cites that reference by its bare id (`eng-7`) no longer finds it and falls back to the order's first reference.

## Desired behavior

A bare id that matches exactly one pinned reference finds it.

## Definition of done

```gherkin
Scenario: Bare id in a gap of a gap
  Given a gap of a gap pins habits:eng-7 and no own eng-7
  When a stop cites eng-7
  Then it routes to habits:eng-7's owner
```
