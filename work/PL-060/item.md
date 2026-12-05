# PL-060: Outside edits can wait past two seconds on the desktop

Bug

## Current behavior

Found by the final judge panel on PL-050 (GPT-6.2 sol), 2026-12-04. Not yet reproduced by the orchestrator. The judge found two cases that miss the two-second rule:

- While a text field with something typed in it has focus, an outside edit to the open feature is held until the field loses focus.
- An outside edit to an earlier line of a feature's history, with `record.json` unchanged, sends no refresh to the open feature.

## Desired behavior

docs/REPOSITORY-FORMAT.md section 6: outside edits are shown on desktop and phone within two seconds. The feature underneath a focused field refreshes on time and keeps the field and its draft.

Both cases reproduced 2026-12-05: `busy()` in `src/web/js/live.js` held every change while a focused field had text, and `src/server/live.js` counted a `log.jsonl`-only change as the record's, so `announce` skipped it when the record's fingerprint was the one last told.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a focused field with typed text no longer holds a change back at all; only an input-method composition still waits. `keepPlace` puts the focus, caret and draft back into the same field (same path and same name, placeholder, label and key) and fires an `input` event so the view hears the draft. If the repaint removes the field, its draft is not put anywhere else on screen. An outside change to `log.jsonl` is now told like an outside `record.json` change: this process remembers the log revisions it wrote.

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
