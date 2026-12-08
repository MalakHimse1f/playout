# PL-590: On Windows the playout answer CLI tests look for the script at a C:\C:\ path

Bug
Category: Minor bugs
Parent: PL-385
Serves: Better tools
Changes: flow playout answer

## Current behavior

Found by the PL-385 run and review of PR #6 (2026-12-08). On Windows the `playout answer` CLI tests build the script path from a file URL's pathname and get `C:\C:\...\bin\playout.js`, so they cannot find the script and fail.

## Desired behavior

The tests build the path with `fileURLToPath`, so they find `bin/playout.js` on Windows, macOS and Linux.

## Definition of done

```gherkin
Scenario: CLI tests on Windows
  Given a Windows checkout
  When the playout answer CLI tests run
  Then they find bin/playout.js and pass
```
