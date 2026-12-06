# PL-277: Focus after a reload or a closed dialog can land on the wrong control

Bug
Category: Minor bugs
Parent: PL-130
Serves: Better tools
Changes: flow keyboard focus

## Current behavior

Found by the PL-130 review (2026-12-05). Since PL-130 a closing dialog gives focus to the control carrying the opener's `data-k` when the opener was redrawn. The search covers the whole page, the closing dialog included, so a duplicate `data-k` elsewhere can take focus. In Safari a click does not focus a button, so after a profile reload focus jumps to the last control that had focus (for example the catalog filter) or to the heading. A control due to get focus back while still disabled can take it on a later, unrelated repaint.

## Desired behavior

Focus returns only to the opener's replacement inside the opener's nearest surviving container, a click counts as using a control in every browser, and a pending focus return is dropped once anything else gets focus.

## Definition of done

```gherkin
Scenario: Duplicate key elsewhere
  Given two controls on the page share a data-k
  When a dialog opened from the second one closes after a repaint
  Then focus is on the second one's replacement

Scenario: Click in Safari
  Given the owner clicks Export to repository in Safari
  When the profile reloads
  Then focus is on the export button
```
