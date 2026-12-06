# PL-481: The start-up line about an interrupted concept step names the feature by its id and the concept by number

Bug
Category: UI/UX
Parent: PL-407
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-407 run and review (2026-12-06). The line Playout prints at start-up after settling an interrupted change, Undo or Make a demo names the feature by its id (for example "a-personal-finance-app-for-people-paid-t") and the concept by number, not by their titles.

## Desired behavior

The start-up line names the feature by its title and the concept by its title, so the owner can tell which work was put back.

## Definition of done

```gherkin
Scenario: Start-up names the feature and concept by title
  Given Make a demo of concept 1 "Runway" in the feature "Paycheck planner" was cut short
  When Playout starts
  Then the start-up line names "Paycheck planner" and "Runway"
  And it does not show the feature's id
```
