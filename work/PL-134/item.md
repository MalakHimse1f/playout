# PL-134: Measured so far includes earlier slices

Bug
Category: Serious bugs
Parent: PL-081
Serves: Better tools
Changes: Backlog/Measured so far

## Current behavior

In a new slice, the Backlog's "Measured so far" includes runs and tokens from earlier slices. Found by the PL-081 run and review, 2026-12-05.

## Desired behavior

Measured so far counts only the current slice's runs and tokens.

## Definition of done

```gherkin
Scenario: Round 2 starts
  Given slice 1 used runs and tokens
  When the user starts the next round
  Then Measured so far for slice 2 starts at zero
```
