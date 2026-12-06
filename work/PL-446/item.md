# PL-446: The Answer dialog loses the typed answer when saving fails, and focus lands on the wrong button

Bug
Category: Minor bugs
Parent: PL-219
Serves: Better tools
Changes: Spec/ready check

## Current behavior

Found by the PL-219 run and review (2026-12-06). The assumption Answer dialog closes and loses the typed answer when saving fails (it returns `null` where the app uses `undefined`). After answering, focus goes back to the first `data-k="answer"` button, which may belong to a different assumption, or to nothing.

## Desired behavior

A failed save keeps the dialog open with the answer and the error, and after answering focus returns to that assumption's row.

## Definition of done

```gherkin
Scenario: Save fails
  Given I typed an answer to an assumption
  When saving it fails
  Then the dialog stays open with my answer and says why
```
