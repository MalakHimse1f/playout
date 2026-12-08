# PL-591: After a redraft renames a linked decision, its question file is linked again only on the next redraft

Bug
Category: Minor bugs
Parent: PL-385
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-385 run and review of PR #6 (2026-12-08). When a redraft renames a decision linked with authority record, the old link is dropped and its question file is given back, but the renamed decision is linked to that file only on the redraft after.

## Desired behavior

A redraft that renames a linked decision keeps it linked to the same question file, or links it again in the same save.

## Definition of done

```gherkin
Scenario: Renamed decision
  Given a decision linked with authority record to D-01
  When a redraft renames that decision
  Then after that redraft the renamed decision is linked to D-01
```
