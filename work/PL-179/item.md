# PL-179: A failed agent start can leave a grandchild running

Bug
Category: Minor bugs
Parent: PL-125
Serves: Better tools
Changes: flow agent runner

## Current behavior

`killTree` (`src/server/runner/lib/proc.js` ~108) returns early once the child has exited, so it never signals the process group; a launcher that started its own child and then quit would leave that child running. Since PL-125 an opencode run retries on a fresh port when opencode's output says the address is in use, but the match relies on opencode's wording (not checked against real opencode, nor whether `--port=0` reports the bound port), and after the third busy start the error says "OpenCode server exited before the prompt finished" and drops the collected output (`src/server/runner/adapters/opencode.js` ~201). Found by the PL-125 run and review, 2026-12-05.

## Desired behavior

Stopping a run always stops its whole process group, and a run that can't get a port says so with opencode's own output.

## Definition of done

```gherkin
Scenario: Busy port on every try
  Given opencode reports its port taken on all three starts
  When Playout starts an opencode run
  Then the run fails saying the port was busy, with opencode's output
```
