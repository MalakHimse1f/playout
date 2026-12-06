# PL-510: While a run is in progress the top bar calls it "Research" but Agent activity says "Researching"

Bug
Category: UI/UX
Parent: PL-236
Serves: Better tools
Changes: Top bar/Agent activity

## Current behavior

Found by the PL-236 run and review (2026-12-06). While the open feature's run is in progress, the top bar names it by its strip word ("Research") while the Agent activity panel names the same run "Researching".

## Desired behavior

The top bar and the Agent activity panel name a running run with the same word.

## Definition of done

```gherkin
Scenario: The top bar and Agent activity name a running run alike
  Given the open feature's run is researching
  When the person reads the top bar and opens Agent activity
  Then both name the run with the same word
```
