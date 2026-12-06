# PL-469: A page size set by a timer after about 600 ms is not caught by the render check

Bug
Category: Moderate bugs
Parent: PL-210
Serves: Better tools
Changes: flow concept checks

## Current behavior

Found by the PL-210 run and review (2026-12-06). The page-size render check reads what html and body declare shortly after the screen loads. A size set by a timer that fires after about 600 ms passes the check and still sets the page size in the demo.

## Desired behavior

A size set later by a timer is caught, for example by watching html and body for size changes for longer, or by refusing timers in drawn screens.

## Definition of done

```gherkin
Scenario: Timer sets the page size
  Given a reply whose screen sets body height to 2000px in a timer after 1000 ms
  When Playout checks the reply
  Then the reply is sent back with "the prototype sets the page size"
```
