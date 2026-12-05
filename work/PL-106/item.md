# PL-106: A decision answered in its backlog file still blocks the Spec gate

Bug

## Current behavior

A feature decision whose answer lives in its linked D-NN file still blocks the Spec gate and pipeline, because nothing maps D-NN letters to the feature's options. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

A decision answered in its linked D-NN file counts as answered for the feature, through a mapping from the file's letters to the feature's options.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): the mapping is explicit, on the link: `options: { "A": "<option id>", ... }` beside `{ repo, item, decision, authority }`. Option order was not used: adding, removing or reordering an option would silently change what a letter means, while a map is edited where it is read. The answer is derived each time the record is read (`readRecord` and every save's return value) and dropped on every save, so `record.json` never holds a second copy and every reader of `choices` (Spec gate, pipeline, Decide, spec writer) sees the same answer. A Decided file the link cannot map (unmapped letter, a letter mapped to no option, own words, a non-letter answer, an unreadable file) leaves the decision open and is reported as a `conflict` on the D-NN, which Decide shows on the file and on the feature's decision. Only the record's own links are weighed; another feature linking the same file reads it on its own.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it), after review: every writer of `record.json` serializes through one helper (`recordJson` in store.js), which leaves the derived choice out, and the revision a save returns is of those bytes. A note on a derived choice is refused with 409 ("answered in <ID> D-NN. Change its note there"), since the file holds the note. Choosing in Playout keeps PL-058's rule: Decide warns, also when the only choice is the derived one, and a choice made anyway is the feature's own and shows as a conflict. Restoring an earlier point keeps the derived choice, since the log never held it.

## Definition of done

```gherkin
Scenario: Backlog answer unblocks the spec
  Given a feature decision linked to a D-NN file with authority backlog
  When the D-NN file is answered
  Then the feature's Spec gate treats that decision as answered
```
