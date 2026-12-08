# PL-611: Accepting a demoted fact's assumption as the default is lost once an agent or the stand-in answers it

Bug
Category: Minor bugs
Parent: PL-601
Serves: Better tools
Changes: Decide/facts canvas

## Current behavior

Found by the PL-601 run and review of PR #9 (2026-12-08). A Facts answer demoted by the evidence check is listed as an assumption. When an agent or the automatic stand-in later answers that fact, the assumption line is reworded to the answer it took, and an owner's earlier "accept as default" on the old wording no longer matches it, so it is dropped without a word.

## Desired behavior

An owner's acceptance stays with the fact, not the wording of its line, or the owner is told the accepted assumption changed and asked again.

## Definition of done

```gherkin
Scenario: Answer after acceptance
  Given the owner accepted a demoted fact's assumption as the default
  When the automatic stand-in answers that fact
  Then the assumption is still shown as accepted, or the owner is told it changed and asked again
```
