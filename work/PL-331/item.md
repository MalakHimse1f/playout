# PL-331: A command-line build that starts during a web Discard can open a work tree being removed

Bug
Category: Moderate bugs
Parent: PL-151
Serves: Better tools
Changes: flow work tree discard

## Current behavior

Found by the PL-151 review (2026-12-06). Since PL-151 command-line builds write a running marker that blocks Discard, but the check and the removal are not one step: a `playout build` that starts just after a web Discard's check can open its work tree while it is being removed.

## Desired behavior

Discard and build start take the same lock, so one waits for or refuses the other.

## Definition of done

```gherkin
Scenario: Build starts during Discard
  Given the owner presses Discard on a feature's work tree
  When a playout build for that feature starts at the same moment
  Then either the build is refused or the Discard is refused
  And no build runs in a half-removed work tree
```

The PL-152 review (2026-12-06) found the same for Merge back: a merge holds no running marker of its own, so a command-line build can start while a merge is running. The same lock should cover merges.
