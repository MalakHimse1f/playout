# PL-296: Nothing outside Decide says why a backlog-linked decision is still open

Bug
Category: Moderate bugs
Parent: PL-166
Serves: Better tools
Changes: Project page/feature list

## Current behavior

Found by the PL-166 run and review (2026-12-05). A feature whose linked D-NN is in conflict (linked from two decisions) or whose link is broken gets no "Needs you" mark on the project page, because `waitsOnPerson` only looks at Open files, and the Spec gate says only "… is not decided". Nothing points the person to the conflict until they open Decide.

## Desired behavior

The project page marks such a feature as waiting on the person, and the Spec gate line gives the reason (linked twice, or the link is broken).

## Definition of done

```gherkin
Scenario: A D-NN linked twice
  Given two features link the same answered D-NN
  When I open the project page
  Then both features are marked Needs you
  And each Spec gate says the question is linked from more than one decision
```
