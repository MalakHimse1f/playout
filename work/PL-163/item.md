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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): words count as already on the page, and so as sent, only when the refresh put them there: they show as words of their own (not inside a longer word, so "Yes" is not in "Yesterday" and "Mon" is not in "Monday") more often after the refresh than before it, or another field now holds exactly them. Otherwise a removed field's words are kept and a field drawn again gets them back. The check is in `keepWords` in `src/web/js/live.js`, which `keepPlace` calls for every repaint.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the toast with the kept words stays until Dismiss is pressed. A later toast shows beside it instead of replacing it, Copy leaves it up, and the words of several fields closed by refreshes gather in the one toast. Long words scroll inside it, at most six lines high.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): every field typed in since it was drawn keeps its words through a refresh, not only the focused one. A field drawn again with exactly the person's words is taken as saved: it holds them by itself, and a later outside change to that field shows as it is.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the Enter case is confirmed in `keepPlace` but not seen in a screen today. The old code filled a field sent with Enter again whenever the save's repaint drew it empty, but every Enter handler in the app clears its own field before or without such a repaint, and Ask's field is outside the page `keepPlace` covers. The rule above (the refresh put the words on the page) now leaves such a field empty.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): `keepPlace` itself waits while an input method is composing a word in a field on the page, so the backlog repaint, job updates and the person's own saves wait for the word too, instead of each call going through `whenCalm`. The decision canvas uses `keepWords`, the focus, caret and words part of `keepPlace`, in place of its own focus and caret restore, because it keeps its own scroll.
