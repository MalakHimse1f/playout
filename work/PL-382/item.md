# PL-382: A number key above a fact card's answer count switches step

Bug
Category: Minor bugs
Parent: PL-171
Serves: Better tools
Changes: Decide/fact cards

## Current behavior

Found by the PL-171 run and review (2026-12-06). On a fact card, a number key above the answer count switches step (4 opens Scope). On Platforms these keys used to be ignored.

## Desired behavior

While a fact card is open, number keys above its answer count do nothing.

## Definition of done

```gherkin
Scenario: Press 4 on a card with three answers
  Given a fact card with three answers is open
  When I press 4
  Then the step does not change
```
