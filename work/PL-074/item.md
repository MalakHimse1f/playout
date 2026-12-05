# PL-074: Review allowance test fails now and then under full-suite load

Bug

## Current behavior

`test/server/review.test.js` "fix rounds stop when the agent time reaches an allowance in agent time" sometimes fails during a full `node --test` run and passes on its own. It was seen in the PL-017 run on 2026-12-04, and an unnamed full-suite failure was seen once in the PL-013 run.

## Desired behavior

The test measures agent time without depending on wall-clock timing, so it passes on every full run.

## Definition of done

```gherkin
Scenario: Full suite under load
  Given the full test suite runs with other work on the machine
  When the review allowance test runs
  Then it passes on every run, without depending on how long the machine takes
```
