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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the Platforms card shows its answers with the same answer list and primary action every fact card uses (Keep this answer, Change to this answer), and the feature's own device switches stay under them, headed "Devices for this feature". They set different things: the answer is the fact, the switches are the feature's own devices, which still win over the answer (PL-117), and the note says when they do. Numbers 1 to N now pick an answer on the Platforms card as on every fact card, so the device switches there no longer carry numbers and are switched by click. Closed, the Platforms row and its inspector read as the confirmed answer, not as the devices. `targetsAnswerNote` takes the fact's id and names only that fact's answer. A device switch's toast is read from the record that comes back: it says the device was added or left out only when it was, and otherwise says it did not switch and which devices the feature ships to.

Review 2026-12-06: so the answer list and the switches on one card don't read as two controls for one thing, one sentence under "Devices for this feature" ties them together: "They follow the answer above until you switch one." until the feature has devices of its own, then "Picked for this feature, so they win over the answer above."

## Definition of done

```gherkin
Scenario: Change the Platforms answer
  Given a confirmed Platforms answer "iPhone first"
  When the person opens the Platforms card
  Then they can see and change that answer
```
