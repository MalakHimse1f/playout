# PL-381: After Confirm or Change to this answer, focus drops to the page on every fact card

Bug
Category: Minor bugs
Parent: PL-171
Serves: Better tools
Changes: Decide/fact cards

## Current behavior

Found by the PL-171 run and review (2026-12-06). After Confirm or Change to this answer on any fact card, keyboard focus drops to the page body. This predates PL-171.

## Desired behavior

After confirming, focus moves to the next open card or back to the card's answer.

## Definition of done

```gherkin
Scenario: Confirm with the keyboard
  Given a fact card is open and I press Confirm with the keyboard
  When the answer is saved
  Then focus is on the next fact card
```
