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

## Definition of done

```gherkin
Scenario: Make a demo cut short
  Given Make a demo was interrupted mid-swap
  When Playout starts
  Then the start-up line says an interrupted Make a demo was settled
```
