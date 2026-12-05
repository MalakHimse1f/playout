# PL-078: HTTP tests fail when another Playout server is running

Bug

## Current behavior

`test/http/kits-by-kind.test.js` failed with "Playout is already running: open http://localhost:4856" while another Playout server, likely a parallel test run in another worktree, was using that port. When a port already answers as Playout, `src/server/http.js` (~2043) refuses to start. Tests that start a server on a fixed or guessed port therefore depend on what else is running on the machine. Found by the PL-021 runner, 2026-12-04.

## Desired behavior

Tests start their servers on a port the OS picks, so a full suite passes while other Playout servers or test runs are up.

## Definition of done

```gherkin
Scenario: Two full runs at once
  Given another Playout server is running on this Mac
  When the full test suite runs
  Then no test fails because Playout is already running on its port
```
