# PL-560: On Linux, findBrowser() finds no browser unless PLAYOUT_CHROME is set

Bug
Category: Moderate bugs
Serves: Better tools
Changes: flow headless Chrome

## Current behavior

Found by the review of PR #1 (2026-12-07). In `src/server/raster.js`, `standardPlaces()` lists browser paths for Windows and macOS but returns an empty list on Linux. Without `PLAYOUT_CHROME` or a chrome-headless-shell under `~/.t3/tools`, `findBrowser()` throws "No browser found for screenshots" even when Chrome or Chromium is installed in the usual place.

## Desired behavior

On Linux, `findBrowser()` also checks `/usr/bin/google-chrome`, `/usr/bin/chromium` and `/usr/bin/chromium-browser`, in that order, after `PLAYOUT_CHROME` and the headless shell.

## Definition of done

```gherkin
Scenario: Chrome installed in the usual Linux place
  Given a Linux machine with /usr/bin/google-chrome
  And PLAYOUT_CHROME is not set
  When findBrowser() runs
  Then it returns /usr/bin/google-chrome

Scenario: Only Chromium installed
  Given a Linux machine with /usr/bin/chromium-browser and no google-chrome or chromium
  And PLAYOUT_CHROME is not set
  When findBrowser() runs
  Then it returns /usr/bin/chromium-browser
```
