# PL-071: Decide toasts and live notes overlap on a phone

Bug

## Current behavior

On a phone, Decide drops toasts from the top, just below the top bar, where live notes also appear. The two can overlap. Found by the PL-016 runner, 2026-12-04.

## Desired behavior

On a phone in Decide, a toast and a live note are both readable when they show at the same time.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): one shared rule in ui.js (`dropBelow`), not a Decide-only patch: whichever of a toast and a live note shows second drops to just below the other, 6px apart (the toast stack's gap). It only acts where the two would overlap, which today is Decide on a phone, where both sit at the top; desktop toasts stay at the bottom. It needs a few lines of script because CSS cannot know how tall a wrapping note is. Each is placed once when it shows and does not move back up when the other goes.

## Definition of done

```gherkin
Scenario: Toast while a live note shows
  Given Decide is open at phone width with a live note showing
  When a toast appears
  Then the toast and the live note do not overlap
```
