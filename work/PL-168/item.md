# PL-168: A record-authority question file can quietly stay Open

Bug
Category: Serious bugs
Parent: PL-107
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Since PL-107 Playout updates a D-NN file linked with authority record when the feature's choice changes, but when the file can't be written or can't hold the answer (no letter for the option, own words without a Custom answers line) it stays Open with no note in Decide; a crashed save replayed on startup doesn't rewrite it until the next save; the BACKLOG.md Status cell is left as is, so an item stays at Needs decision after Playout answers its last question; letters in a generated file follow the record's option order, so removing or reordering an option shifts them. Found by the PL-107 run and review, 2026-12-05.

## Desired behavior

Decide says when a linked question file could not be updated and why, and the item's status can be moved on from there.

## Definition of done

```gherkin
Scenario: Answer the file can't hold
  Given a feature decision linked with authority record to a D-NN file without a Custom answers line
  When the person answers in their own words
  Then Decide says the question file stays Open and why
```

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the one writer of D-NN views (writeDecisionViews in src/server/store.js) is reached from every save: saveRecord, and every transaction as it is applied, so a live request-path save and a crashed one replayed on the next read both write the view. Why a view does not hold the feature's answer is worked out when it is read, not stored: the server compares the file with what Playout would write and sends `view: { open, why }` on the D-NN (null when it holds the answer). `open` is true when the file stays Open because it cannot hold the answer (no letter for the chosen option, or own words where BACKLOG.md has no Custom answers line); otherwise the last write failed (said by its error code, never the message, which names a local path) or the file was changed since. Decide shows it as an alert on the feature's decision, "<ID> D-NN stays Open." with the reason and a button to open the file, and on the file's card, and reads the linked item again whenever the feature's answer to a viewed decision changes, since the file itself may not change.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): Playout moves the item on itself rather than offering it. Once a view it writes leaves the item with no open question (no Open D-NN, no inline "Decision needed:" line) and the Status cell says Needs decision, it sets the backlog's waiting status, the same move an answer through the phone makes (section 4). It changes nothing in a BACKLOG.md with conflict markers, one that reads only, or one that lists the item twice, and it never moves an item back to Needs decision when an answer is taken back.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a link with authority `record` keeps its view's letters in `link.options`, added in recordJson (the one serializer of record.json) for each option the map does not name yet, the first free letter in the record's order. A letter is never moved or given again, also once its option is removed, and a drafted-again decision keeps that map whole. A new view letters its options by the map. The answer's letter is the one file option whose text is the chosen option's name, else the map's letter, so a view written before this change keeps answering by name.
