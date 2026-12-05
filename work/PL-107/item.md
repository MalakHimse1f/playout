# PL-107: Playout never writes the read-only copy of a question it answers

Bug

## Current behavior

Nothing generates the Authority: record D-NN file for a question Playout answers, or updates its Status when Playout answers, so ShapeShiftr2's checker keeps the item at Needs decision. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

When Playout is the authority, it writes and updates the read-only D-NN view with Status and Answer.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): every save of a feature record (choose, own words, take back, restore, the phone's request path, agent runs) brings each D-NN view it answers through a link with authority `record` up to date. A view not there yet is generated whole from the record: title, the decision's given and when (then its why) as the Question, its options lettered A, B, ... in the record's order (added options after the proposed ones), the proposed option as the Recommendation; em dashes in that generated text become commas, since both checkers refuse them. A view that is there, such as a hand-written one, keeps every line except its Status line and its Answer. The letter is the one the link's `options` map gives the chosen option, else the one file option whose text is the option's name; with neither, or own words in a backlog without the Custom answers line, the view stays Open rather than show a guessed answer. A note goes into the view exactly as written where the backlog declares Custom answers, and is left out otherwise; Playout never changes a person's words. Playout writes only a file that is not there yet or is marked `Authority: record`, linked from that one decision in the whole project (a D-NN two decisions link, in any features, is never written), only inside an item folder that already exists (it creates `decisions/` there), and never a file with conflict markers. It leaves the item's Status cell in BACKLOG.md as it is: section 4 lets any client finish that second write, and Playout's status writer checks what a background save cannot. A view that cannot be written does not fail the save and shows no note yet; the next save tries again and Decide shows the file as it is. Decide does not call Playout's own rewrite of a view an outside edit (`own` on the decision). PL-105's skip of record-authority files in Decide's "needs you" stays right: the view is Open exactly while the feature's own decision is, which Decide already counts.

## Definition of done

```gherkin
Scenario: Record-authority view stays current
  Given a feature decision linked with authority record
  When it is answered in Playout
  Then its D-NN file shows Decided with that answer
```
