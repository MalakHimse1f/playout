# PL-096: Phone backlog builds have no merge back

Bug

## Current behavior

Backlog builds started from the phone get no Ready to merge, Copy instructions or Merge back; their branches are left for a person. Found by the PL-047 run and review, 2026-12-05.

## Desired behavior

Phone backlog builds offer the same Ready to merge flow as feature builds.

## Definition of done

```gherkin
Scenario: Merge back a phone backlog build
  Given a backlog build started from the phone has passed review
  When the owner opens it
  Then it shows Ready to merge with Copy instructions and Merge back
```
