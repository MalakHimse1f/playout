# PL-106: A decision answered in its backlog file still blocks the Spec gate

Bug

## Current behavior

A feature decision whose answer lives in its linked D-NN file still blocks the Spec gate and pipeline, because nothing maps D-NN letters to the feature's options. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

A decision answered in its linked D-NN file counts as answered for the feature, through a mapping from the file's letters to the feature's options.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the mapping is explicit, on the link: `options: { "A": "<option id>", ... }` beside `{ repo, item, decision, authority }`. Option order was not used: adding, removing or reordering an option would silently change what a letter means, while a map is edited where it is read. The answer is derived each time the record is read (`readRecord` and every save's return value) and dropped on every save, so `record.json` never holds a second copy and every reader of `choices` (Spec gate, pipeline, Decide, spec writer) sees the same answer. A Decided file the link cannot map (unmapped letter, a letter mapped to no option, own words, a non-letter answer, an unreadable file) leaves the decision open and is reported as a `conflict` on the D-NN, which Decide shows on the file and on the feature's decision. Only the record's own links are weighed; another feature linking the same file reads it on its own.

## Definition of done

```gherkin
Scenario: Backlog answer unblocks the spec
  Given a feature decision linked to a D-NN file with authority backlog
  When the D-NN file is answered
  Then the feature's Spec gate treats that decision as answered
```
