# PL-060: Outside edits can wait past two seconds on the desktop

Bug

## Current behavior

Found by the final judge panel on PL-050 (GPT-6.2 sol), 2026-12-04. Not yet reproduced by the orchestrator. The judge found two cases that miss the two-second rule:

- While a text field with something typed in it has focus, an outside edit to the open feature is held until the field loses focus.
- An outside edit to an earlier line of a feature's history, with `record.json` unchanged, sends no refresh to the open feature.

## Desired behavior

docs/REPOSITORY-FORMAT.md section 6: outside edits are shown on desktop and phone within two seconds. The feature underneath a focused field refreshes on time and keeps the field and its draft.

## Definition of done

```gherkin
Scenario: A focused field does not hold back an outside edit
  Given a person has typed into a text field on the open feature and it has focus
  When an outside edit changes that feature
  Then the feature refreshes within two seconds
  And the field keeps its focus and typed draft

Scenario: An edit to earlier history refreshes the feature
  Given a feature is open on the desktop
  When an outside edit changes an earlier line of its history and record.json is unchanged
  Then the open feature refreshes within two seconds
```
