# PL-254: Fix-round allowance and Outcomes round spend are tested only by reading source text

Bug
Category: Minor bugs
Parent: PL-134
Serves: Better tools
Changes: flow fix rounds

## Current behavior

Found by the PL-134 review (2026-12-05). The fix-round allowance check and Outcomes' spend for the current round are covered only by tests that read the source text. No test runs either behavior.

## Desired behavior

Each has a test that runs it: fix rounds stop when the current slice's agent time reaches its allowance, and Outcomes' round spend counts only the current round.

## Definition of done

```gherkin
Scenario: Fix rounds in slice 2
  Given slice 1 used its whole allowance
  And slice 2 has used none
  When a test runs a fix round in slice 2
  Then the round is allowed
  And breaking the slice filter makes the test fail
```
