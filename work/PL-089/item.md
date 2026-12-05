# PL-089: Visual direction checks don't match their guidance

Bug

## Current behavior

guidance/stages/visual.md asks for text contrast of at least 4.5:1 and summaries of at most 30 words, but the validator checks no contrast and allows 40 words. Found by the PL-046 run and review, 2026-12-05.

## Desired behavior

The validator enforces what the guidance asks: text contrast of at least 4.5:1 and the same summary limit.

## Definition of done

```gherkin
Scenario: Low-contrast direction is refused
  Given an agent proposes a direction whose text color fails 4.5:1 against its background
  When the output is checked
  Then it is refused with the contrast named
```
