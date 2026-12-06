# PL-443: Decided assumptions can't be seen or reopened from the Spec

Bug
Category: UI/UX
Parent: PL-219
Serves: Better tools
Changes: Spec/ready check

## Current behavior

Found by the PL-219 run and review (2026-12-06). Since PL-219 an owner can accept or answer a build-changing assumption on the Spec's ready check, but decided ones can't be seen there and the `reopen` operation has no button.

## Desired behavior

The ready check lists decided assumptions with who decided and a Reopen button.

## Definition of done

```gherkin
Scenario: Reopen an accepted default
  Given an assumption was accepted as the default
  When I open the Spec's ready check
  Then I see it with who accepted it and can reopen it
```
