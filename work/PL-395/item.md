# PL-395: Pane lists without bullets may not be read as lists by VoiceOver

Bug
Category: Minor bugs
Parent: PL-177
Serves: Better tools
Changes: Backlog/work order pane

## Current behavior

Found by the PL-177 run and review (2026-12-06). `.bl-ul` turns off list bullets with `list-style: none`, which Safari and VoiceOver can read as not a list. The pattern is used across the work-order pane, including the new Engineering records section.

## Desired behavior

Pane lists keep list semantics in Safari (for example `role="list"`).

## Definition of done

```gherkin
Scenario: VoiceOver reads the engineering records
  Given the pane lists two engineering records
  When VoiceOver reaches the list in Safari
  Then it announces a list of 2 items
```
