# PL-584: A repository using git's reftable storage gets git's raw text instead of "main is busy"

Bug
Category: Minor bugs
Parent: PL-343
Serves: Better tools
Changes: flow merge back

## Current behavior

Found by the PL-343 run and review of PR #5 (2026-12-08). The "main is busy" refusal is matched on the lock-file message of git's usual ref storage. A repository with the newer reftable storage reports a held ref in other words, so the owner sees git's own text.

## Desired behavior

A held ref in a reftable repository gets the same "main is busy" refusal.

## Definition of done

```gherkin
Scenario: Reftable ref held
  Given an owner's repository using reftable storage with its refs locked by another git process
  When the owner merges the build back
  Then the refusal says main is busy and nothing of the owner's was changed
```
