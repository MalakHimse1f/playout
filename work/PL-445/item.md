# PL-445: The held-assumption detail in the document's ready check is cut off at 1440 px

Bug
Category: UI/UX
Parent: PL-219
Serves: Better tools
Changes: Spec/ready check

## Current behavior

Found by the PL-219 run and review (2026-12-06). In the spec document view, the held-assumption detail on the ready check is cut off at 1440 px, so the instruction to accept it as the default or answer it is lost.

## Desired behavior

The detail wraps and the instruction comes first; nothing is clipped at 1440, 800 and 360 px.

## Definition of done

```gherkin
Scenario: Held assumption at 1440 px
  Given an assumption that changes the build has no owner decision
  When I view the spec document at 1440 px
  Then the whole instruction to accept or answer it is visible
```
