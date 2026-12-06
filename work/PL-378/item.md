# PL-378: Picking a Platforms answer doesn't show what it would set

Bug
Category: UI/UX
Parent: PL-171
Serves: Better tools
Changes: Decide/Platforms fact card

## Current behavior

Found by the PL-171 run and review (2026-12-06). The Platforms side panel lists the current devices under "What these targets set" instead of what each answer sets, unlike other facts, and picking an answer doesn't preview what it would change until you confirm.

## Desired behavior

The side panel shows what the picked answer sets, as other facts do.

## Definition of done

```gherkin
Scenario: Pick a different answer
  Given Platforms is confirmed as iPhone only
  When I pick iPhone and Duo without confirming
  Then the side panel shows what iPhone and Duo would set
```
