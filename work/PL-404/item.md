# PL-404: File errors still carry local paths into job errors and Undo's error reply

Bug
Category: Minor bugs
Parent: PL-209
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-209 run and review (2026-12-06). Error messages from file operations still carry local paths into job errors and into Undo's 500 response. This predates PL-209. Start-up's line for a refused swap marker also repeats itself ("left it as it is: ... so it was left as it is.").

## Desired behavior

Job errors and replies use plain words with no local path, and the start-up line says it once.

## Definition of done

```gherkin
Scenario: Undo fails on a locked file
  Given Undo fails because a concept file is locked
  When the reply reaches the page
  Then it gives a plain reason with no local path
```
