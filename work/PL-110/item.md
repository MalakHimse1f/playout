# PL-110: A refresh can drop typing in fields with no draft store

Bug

## Current behavior

Since PL-060 the page repaints under a focused field. If the repaint removes a plain field that has no draft store (the question-box answer in decide/threads.js, the surface sample-text inputs in layout/surfaces.js), its typed text disappears mid-typing. sameField in src/web/js/live.js also accepts any field when none of name, placeholder, aria-label or data-k is set and ignores id. docs/ARCHITECTURE.md still says typed text is never taken away. Found by the PL-060 run and review, 2026-12-05.

## Desired behavior

Typed text is never lost on a refresh: a removed field's words are kept in a draft store or shown in a note, fields are matched by id too and never by path alone, and the docs match.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the fix is in keepPlace, for every field, with no per-field draft stores. The field being typed in keeps its words when drawn again; if the repaint removed it, its words show in a toast with Copy (a live note takes no clicks), unless the page already shows them. Other fields the person typed in but left are not put back, since a value already sent could then cover a newer one from the record.

## Definition of done

```gherkin
Scenario: Typing survives a repaint that removes the field
  Given a person is typing an answer in a question box
  When an outside edit repaints the view and the box is removed
  Then their typed words are still shown to them
```
