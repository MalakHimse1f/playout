# PL-107: Playout never writes the read-only copy of a question it answers

Bug

## Current behavior

Nothing generates the Authority: record D-NN file for a question Playout answers, or updates its Status when Playout answers, so ShapeShiftr2's checker keeps the item at Needs decision. Found by the PL-058 run and review, 2026-12-05.

## Desired behavior

When Playout is the authority, it writes and updates the read-only D-NN view with Status and Answer.

## Definition of done

```gherkin
Scenario: Record-authority view stays current
  Given a feature decision linked with authority record
  When it is answered in Playout
  Then its D-NN file shows Decided with that answer
```
