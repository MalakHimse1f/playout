# PL-615: Scope's suggested cut skips decisions the Owner settled, so it can tell the Owner no cut is enough

Bug
Category: Minor bugs
Parent: PL-612
Serves: Better tools
Changes: Scope/cut suggestion

## Current behavior

Found by the review of PR #11, the PL-612 Owner seat (2026-12-10). The Scope step works out its suggested cut with the decision locks for no seat. Decisions the Owner settled by choosing count as locked there, so the suggested cut leaves them out. In the Owner seat it can say "No cut is enough" when a cut on an Owner-settled decision would bring the slice inside the allowance.

## Desired behavior

In the Owner seat, the suggested cut considers every decision the Owner can change.

## Definition of done

```gherkin
Scenario: Owner's cut
  Given the Owner settled a decision whose thin option would bring the slice inside the allowance
  When the Owner opens Scope
  Then the suggested cut includes that decision
```
