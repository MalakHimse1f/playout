# PL-150: Other optional packages' requests can 404 when the package is absent

Bug
Category: Minor bugs
Parent: PL-097
Serves: Better tools
Changes: flow optional packages

## Current behavior

Since PL-097 the page skips reports when the reports package isn't loaded (`me.packages`). The gaps panel (`src/web/js/backlog/gap.js`) still requests `/gaps` and hides the 404 when the small-changes package is missing, and the Backlog's capabilities, engineering, handoff, profile and playbook parts never check `me.packages`. Found by the PL-097 runner, 2026-12-05.

## Desired behavior

No page part requests a route from a package the server didn't load.

## Definition of done

```gherkin
Scenario: Server without optional packages
  Given the server loaded no optional packages
  When the user opens a feature and its Backlog
  Then no request fails with 404
```
