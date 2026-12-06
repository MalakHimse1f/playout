# PL-307: Stopped builder calls are missing from the feature's runs

Bug
Category: Moderate bugs
Parent: PL-034
Serves: Better tools
Changes: Runs and cost/run list

## Current behavior

Found by the PL-034 run and review (2026-12-06). When a build is stopped, the builders' calls are not listed among the feature's runs, so their tokens, time and cost are not counted in Runs and cost or Measured so far.

## Desired behavior

A stopped builder call is listed as a stopped run with the tokens and time it used.

## Definition of done

```gherkin
Scenario: Stop a build after 20 seconds
  Given three builders were working
  When the owner stops the build
  Then Runs and cost lists three stopped runs with their tokens and time
```
