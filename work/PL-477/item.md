# PL-477: A demo-only retry still says Working on this change and Changing the concept, and the earlier failure's toast stays up

Bug
Category: UI/UX
Parent: PL-408
Serves: Better tools
Changes: Concepts canvas/concept actions

## Current behavior

Found by the PL-408 run and review (2026-12-06). While a retry that rebuilds only the demo runs, the canvas still says "Working on this change" and the top bar says "Changing the concept", not that only the demo is being rebuilt. The earlier failure's toast ("...trying again rebuilds only the demo") also stays up during the retry.

## Desired behavior

While a demo-only retry runs, the canvas and the top bar say that only the demo is being rebuilt, and the earlier failure's toast is gone.

## Definition of done

```gherkin
Scenario: Retry that rebuilds only the demo
  Given a change whose demo rebuild failed and whose screens were kept
  When the owner presses Try again
  Then the canvas says the demo is being rebuilt
  And the top bar says the demo is being rebuilt
  And the earlier failure's toast is no longer shown
```
