# PL-376: Platforms reads as the answer in some places and as the devices in others

Bug
Category: UI/UX
Parent: PL-171
Serves: Better tools
Changes: Decide/Platforms fact card

## Current behavior

Found by the PL-171 run and review (2026-12-06). Since PL-171 the facts row and inspector read Platforms as the confirmed answer ("iPhone only"), while the left panel's Platforms line, the spec tree and spec.md list the devices ("iPhone 17, iPhone Duo"). When the feature's own devices differ from the answer the places disagree with no note.

## Desired behavior

Every place that shows Platforms shows the devices the feature ships to, and says when they differ from the confirmed answer.

## Definition of done

```gherkin
Scenario: Own devices differ from the answer
  Given Platforms is confirmed as iPhone only and the feature has both devices on
  When I read the left panel and the spec
  Then both name both devices and note that they differ from the answer
```
