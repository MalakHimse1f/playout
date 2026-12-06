# PL-388: Unlinking a view is not byte-exact when its Answer section ended oddly

Bug
Category: Minor bugs
Parent: PL-172
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-172 run and review (2026-12-06). Unlinking a view puts the D-NN file back as it was, except when the Answer section ended with an extra blank line or the file had no final newline.

## Desired behavior

Unlink restores the file byte for byte in every case.

## Definition of done

```gherkin
Scenario: File without a final newline
  Given D-01 had no final newline before it was linked
  When the decision is unlinked
  Then D-01 is byte for byte as it was
```
