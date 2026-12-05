# PL-125: The opencode adapter's port can be taken before opencode starts

Bug

## Current behavior

The opencode adapter asks the OS for a free port, closes it, then hands the number to the opencode child (`src/server/runner/adapters/opencode.js` ~21). Another process can take the port in between, and the run fails to start. Found by the PL-078 review, 2026-12-05.

## Desired behavior

The run does not fail because the port was taken between picking and starting; opencode picks its own port, or Playout retries with a fresh one.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): Playout retries, up to 3 starts, each on a fresh port, and only when opencode's output says the address is in use (EADDRINUSE, "address already in use" or "port N in use"). Letting opencode pick its own port (`--port=0`) was not used because its bound-port report could not be checked without running real opencode.

## Definition of done

```gherkin
Scenario: Port taken in between
  Given another process takes the picked port before opencode starts
  When Playout starts an opencode run
  Then the run starts on a free port
```
