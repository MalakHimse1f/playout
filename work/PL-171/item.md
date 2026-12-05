# PL-171: The Platforms answer can't be changed from its card

Bug
Category: Serious bugs
Parent: PL-117
Serves: Better tools
Changes: Decide/Platforms fact card

## Current behavior

Since PL-117 a feature's own devices win over a facts answer about targets and a note says so, but the Platforms fact card shows only device switches, so a person can't change the confirmed Platforms answer from Decide (the card can say "confirmed by Lane: iPhone first" with both devices ticked). When several facts set targets, `targetsAnswerNote` (`src/core/targets.js` ~64-68) always names the last fact's answer, and every target-setting card shows that note, so one fact's card can quote another's answer. A device switch can show "Added X to this feature" without checking the device ended up on. Found by the PL-117 run and review, 2026-12-05.

## Desired behavior

The Platforms card shows its answer and lets the person change it; each card's note names its own answer; the device toast reflects what happened.

## Definition of done

```gherkin
Scenario: Change the Platforms answer
  Given a confirmed Platforms answer "iPhone first"
  When the person opens the Platforms card
  Then they can see and change that answer
```
