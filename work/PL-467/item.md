# PL-467: A change checks only its own screens for script-set page sizes, so an older screen can lose the change

Bug
Category: Moderate bugs
Parent: PL-210
Serves: Better tools
Changes: flow concept checks

## Current behavior

Found by the PL-210 run and review (2026-12-06). A change renders only the screens in its reply to look for page sizes set by script. An untouched older screen with one passes, then the demo rebuild after the change fails on it with nothing the agent can fix, and the change is lost. The text check already reads every screen.

## Desired behavior

A change checks every screen of the concept for script-set page sizes, as the text check does, and sends an older screen's problem back while the agent can still fix it.

## Definition of done

```gherkin
Scenario: Older screen sets the page size
  Given a concept with a demo whose untouched screen ledger sets body height from script
  When a change to another screen is applied
  Then the reply is sent back naming the ledger screen
  And the change is not lost to a failed demo rebuild
```
