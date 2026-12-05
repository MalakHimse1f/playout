# PL-107: Playout never writes the read-only copy of a question it answers

Bug

## Current behavior

Nothing generates the Authority: record D-NN file for a question Playout answers, or updates its Status when Playout answers, so ShapeShiftr2's checker keeps the item at Needs decision. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

When Playout is the authority, it writes and updates the read-only D-NN view with Status and Answer.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): every save of a feature record (choose, own words, take back, restore, the phone's request path, agent runs) rewrites each D-NN view it answers through a link with authority `record`, whole, from the record: title, the decision's given and when (then its why) as the Question, its options lettered A, B, ... in the record's order (added options after the proposed ones), the proposed option as the Recommendation, and the answer. Em dashes in that generated text become commas, since both checkers refuse them; own words and notes keep the record's words otherwise. An answer the file cannot hold (own words in a backlog without the Custom answers line, an option no letter names) leaves the view Open rather than show another answer. Playout writes only a file that is not there yet or is marked `Authority: record`, only inside an item folder that already exists (it creates `decisions/` there), and never a file with conflict markers. The item's Status cell follows in the same save: Needs decision while a question is open, the waiting status once none is (never back to In progress, as Playout cannot tell an agent is working). A view or status that cannot be written does not fail the save and shows no note yet; the next save tries again and Decide shows the file as it is. Decide does not call Playout's own rewrite of a view an outside edit (`own` on the decision). PL-105's skip of record-authority files in Decide's "needs you" stays right: the view is Open exactly while the feature's own decision is, which Decide already counts.

## Definition of done

```gherkin
Scenario: Record-authority view stays current
  Given a feature decision linked with authority record
  When it is answered in Playout
  Then its D-NN file shows Decided with that answer
```
