# PL-071: Decide toasts and live notes overlap on a phone

Bug

## Current behavior

On a phone, Decide drops toasts from the top, just below the top bar, where live notes also appear. The two can overlap. Found by the PL-016 runner, 2026-12-04.

## Desired behavior

On a phone in Decide, a toast and a live note are both readable when they show at the same time.

## Definition of done

```gherkin
Scenario: Toast while a live note shows
  Given Decide is open at phone width with a live note showing
  When a toast appears
  Then the toast and the live note do not overlap
```
