# PL-497: With Ask open, picking another element on the concepts canvas leaves Ask's Selected line on the old one

Bug
Category: UI/UX
Parent: PL-234
Serves: Better tools
Changes: Concepts canvas/Ask

## Current behavior

Found by the end-to-end check of Make a demo with a real agent (2026-12-06). With Ask open, picking another element on the concepts canvas does not update Ask's "Selected: ..." line, yet the change is sent with the newly picked element. Closing and reopening Ask shows the right one.

## Desired behavior

Ask's "Selected: ..." line follows the element picked on the canvas while Ask is open, so it always names the element the change is sent with.

## Definition of done

```gherkin
Scenario: Selected line follows a new pick
  Given Ask is open with "Selected: Add button"
  When the person picks the balance card on the canvas
  Then Ask shows "Selected: balance card"
```
