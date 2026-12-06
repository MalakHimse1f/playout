# PL-283: The guard against reading slot answers directly misses most core modules

Bug
Category: Minor bugs
Parent: PL-132
Serves: Better tools
Changes: flow slot answers

## Current behavior

Found by the PL-132 review (2026-12-05). The test that blocks reading `record.slotAnswers` directly only scans server code, web code, `playbook-policy.js` and `render.js`. Other core modules could read slot answers without the slice filter and no test would notice.

## Desired behavior

The guard scans every file under src except the helpers that own slot answers.

## Definition of done

```gherkin
Scenario: A new core module reads slot answers directly
  Given a core module reads record.slotAnswers itself
  When the tests run
  Then the guard test fails and names the file
```
