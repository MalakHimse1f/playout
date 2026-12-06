# PL-428: The changed-on-disk message can stay after the draft is writable again

Bug
Category: Minor bugs
Parent: PL-157
Serves: Better tools
Changes: Settings/draft

## Current behavior

Found by the PL-157 run and review (2026-12-06). If the page re-reads the project before the save's reply is recorded, the "changed on disk" message stays on screen after the draft becomes writable again, although Save works.

## Desired behavior

The message clears whenever the draft is writable.

## Definition of done

```gherkin
Scenario: Re-read before the reply
  Given the page re-reads the project before a save's reply arrives
  When the draft is writable again
  Then no changed-on-disk message shows
```
