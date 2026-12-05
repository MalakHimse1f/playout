# PL-163: Typed words can still be lost on a refresh

Bug
Category: Serious bugs
Parent: PL-110
Serves: Better tools
Changes: flow typed words on refresh

## Current behavior

Since PL-110 a removed focused field's words show in a toast, but: the "page already shows it" check (`src/web/js/live.js` ~121) matches any substring of the page, so short answers like "Yes" or "Mon" are skipped and lost; the toast lasts 14 s and any later toast replaces it at once (`ui.js` ~364); a field the person typed in and then left (e.g. surface Title after tabbing to Value) is redrawn from the record and loses unsent words; a field submitted with Enter may be refilled with the words just sent if the save's repaint restores it (unconfirmed). Found by the PL-110 run and review, 2026-12-05.

## Desired behavior

Words a person typed are never lost to a refresh: unsent words in any field come back or stay reachable until dismissed.

## Definition of done

```gherkin
Scenario: Short answer in a removed field
  Given the person has typed "Yes" in a field that a refresh removes
  When the refresh happens
  Then the person can still get "Yes" back
```

Also (PL-108 run, 2026-12-05): `paintCanvas` in `src/web/js/steps/decide.js` has its own focus and caret restore for `.dc-own-field` that duplicates `keepPlace`; the backlog repaint in `src/web/js/state.js` ~462 doesn't wait for an input method to finish a word.
