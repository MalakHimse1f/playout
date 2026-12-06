# PL-380: A Platforms answer with no targets effect never shows the note when the devices differ

Bug
Category: Moderate bugs
Parent: PL-171
Serves: Better tools
Changes: Decide/Platforms fact card

## Current behavior

Found by the PL-171 run and review (2026-12-06). A Platforms answer with no `targets` effect (for example "iPhone and Duo" in the test fixture) never gets the note that the feature's own devices win, even when they differ from it.

## Desired behavior

The note shows whenever the feature's own devices differ from what the confirmed answer says, with or without a targets effect.

## Definition of done

```gherkin
Scenario: Answer without a targets effect
  Given Platforms is confirmed with an answer that has no targets effect
  And the feature's own devices are set
  When I open the Platforms card
  Then the note says the feature's own devices win
```
