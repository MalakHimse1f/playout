# PL-448: The evidence check ignores folder labels in projects with several code folders

Bug
Category: Moderate bugs
Parent: PL-219
Serves: Better tools
Changes: flow ready check

## Current behavior

Found by the PL-219 run and review (2026-12-06). The evidence check in `src/core/evidence.js` ignores folder labels when a project has several code folders, so a reference like "label/path" becomes an unsupported assumption even when the file supports it.

## Desired behavior

A cited path that starts with a folder label is read from that folder.

## Definition of done

```gherkin
Scenario: Labelled path
  Given a project with folders app and server
  And a claim cites server/src/streak.js, which names the screen
  When the ground stage is applied
  Then the claim stays a fact
```
