# PL-407: An interrupted Make a demo or Undo is reported as an interrupted change

Bug
Category: Minor bugs
Parent: PL-211
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-211 run and review (2026-12-06). Since PL-211 Make a demo goes through the same swap as changes. An interrupted Make a demo, or Undo, is reported as an "interrupted change" in the start-up log and in the refusal for a marker Playout did not write.

## Desired behavior

Messages name the kind of step that was interrupted: change, Undo or Make a demo.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): no new field. `.next/swap.json` has carried `kind` (`change`, `undo` or `demo`) since PL-209, and recovery needs it to know which renames are allowed and how to finish, so the messages read that field. A marker without a kind Playout writes stays refused, as before, and is named neutrally.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the start-up line reads "Playout found an interrupted change to concept 1", "an interrupted Undo of concept 1" or "an interrupted Make a demo of concept 1 in <feature> and ...". The refusal reads "An interrupted Make a demo left .next/swap.json in a form Playout does not write ...". When the kind is not known (no marker, an unreadable one, or one with no kind Playout writes), both say "change, Undo or Make a demo" instead of guessing.

## Definition of done

```gherkin
Scenario: Make a demo cut short
  Given Make a demo was interrupted mid-swap
  When Playout starts
  Then the start-up line says an interrupted Make a demo was settled
```
