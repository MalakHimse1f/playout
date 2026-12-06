# PL-421: The phone-build list on the project page doesn't update while you watch

Bug
Category: UI/UX
Parent: PL-154
Serves: Better tools
Changes: Backlog/phone builds

## Current behavior

Found by the PL-154 run and review (2026-12-06). The project page's Builds from the phone list doesn't update from build events; it reloads only when the page opens or regains focus, so a build that finishes while you watch stays at Building now.

## Desired behavior

The list updates live from build events, like the rest of the page.

## Definition of done

```gherkin
Scenario: Build finishes on screen
  Given the project page shows a phone build as Building now
  When the build finishes
  Then the card shows Ready to merge without reloading
```
