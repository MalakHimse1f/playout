# PL-136: Some slice tags say slice 1 until their first update

Bug
Category: Serious bugs
Parent: PL-081
Serves: Better tools
Changes: Feature page/slice tags

## Current behavior

Three placeholders read "slice 1" until they get data: the running total's tag (`bar/tools.js` ~33), the mock's tag, label and empty text (`spec/mock.js` ~52-54), and the "Slice 2" view name when no record is loaded (`backlog/model.js` ~228). Found by the PL-081 run and review, 2026-12-05.

## Desired behavior

Placeholders name the current slice, or no number, from the first paint.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): before the record says which slice it is, a placeholder names no number. The mock's tag stays hidden, its label reads "Compiled mock of the slice" and its empty text "the scenarios of the slice"; the running total's tag stays empty while the total is hidden; the later view is named "Next slice" until a record is loaded, then "Slice 3" in round 2. Words that defaulted to slice 1 when no number was passed (a version's cut, the over-allowance reason, a logged deeper estimate) say "the slice" or "the next slice" instead, and a logged estimate without its slice takes the slice it was made in.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): one source for the number. `sliceNumber` in core/record.js is the only count (backlog/signoff.js re-exports it rather than keeping its own copy, and core/outcomes.js and startNextRound call it), and `sliceWords(n, later)` beside it words a slice whose number may not be known yet: "slice N", or with no number "the slice" / "the next slice".

## Definition of done

```gherkin
Scenario: Round 2 first paint
  Given the project is in round 2
  When the page first paints
  Then no tag or label says slice 1
```
