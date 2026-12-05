# PL-125: The opencode adapter's port can be taken before opencode starts

Bug

## Current behavior

The opencode adapter asks the OS for a free port, closes it, then hands the number to the opencode child (`src/server/runner/adapters/opencode.js` ~21). Another process can take the port in between, and the run fails to start. Found by the PL-078 review, 2026-12-05.

## Desired behavior

The run does not fail because the port was taken between picking and starting; opencode picks its own port, or Playout retries with a fresh one.

## Definition of done

```gherkin
Scenario: Port taken in between
  Given another process takes the picked port before opencode starts
  When Playout starts an opencode run
  Then the run starts on a free port
```
