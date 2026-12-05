# PL-089: Visual direction checks don't match their guidance

Bug

## Current behavior

guidance/stages/visual.md asks for text contrast of at least 4.5:1 and summaries of at most 30 words, but the validator checks no contrast and allows 40 words. Found by the PL-046 run and review, 2026-12-05.

## Desired behavior

The validator enforces what the guidance asks: text contrast of at least 4.5:1 and the same summary limit.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the summary is held to 30 words exactly. Other word limits in the validator allow half as much again before a whole stage is sent back, so this one is now stricter than the rest; switching it to the shared check with 30 would allow up to 45. Contrast is measured for `text` on `background` and on `surface`, the pairs the guide names. The action label sits on `accent` but the sample picks black or white for it, so `accent` is not measured.

## Definition of done

```gherkin
Scenario: Low-contrast direction is refused
  Given an agent proposes a direction whose text color fails 4.5:1 against its background
  When the output is checked
  Then it is refused with the contrast named
```
