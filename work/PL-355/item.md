# PL-355: The kept-words toast's buttons are too small to tap and Dismiss drops focus

Bug
Category: UI/UX
Parent: PL-163
Serves: Better tools
Changes: All screens/toasts

## Current behavior

Found by the PL-163 run and review (2026-12-06). The kept-words toast's Copy and Dismiss buttons are 17 px tall, under the 24 px minimum for tapping on a phone. After Dismiss, keyboard focus falls to the page body.

## Desired behavior

Copy and Dismiss are at least 24 px tall, and after Dismiss focus returns to where it was before the toast was reached.

## Definition of done

```gherkin
Scenario: Dismiss on a phone
  Given the kept-words toast shows at 360 px wide
  When I tap Dismiss
  Then the target was at least 24 px tall and focus returns to the field I was in
```
