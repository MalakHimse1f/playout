# PL-128: Playbook blocking tests read source text instead of using the page

Bug
Category: Minor bugs
Parent: PL-079
Serves: Better tools
Changes: flow Playbook tests

## Current behavior

`test/web/settings-blocking.test.js` (~201) matches the Add rule source line with a regex, and the Show me test reads the marked-parts map from source and checks one sample per path. A reformat fails them; a behavior change can pass them. Found by the PL-079 review, 2026-12-05.

## Desired behavior

The tests render the Playbook section and check Add rule's held state and every validator path's marked part through the page.

## Definition of done

```gherkin
Scenario: Behavior, not text
  Given the Playbook code is reformatted without changing behavior
  When the tests run
  Then they pass, and they fail when Add rule or a marked part breaks
```
