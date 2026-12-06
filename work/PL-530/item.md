# PL-530: When the project counts agent time, the Backlog step's schedule strip labels minutes as days

Bug
Category: UI/UX
Parent: PL-528
Serves: Better tools
Changes: Backlog/plan strip

## Current behavior

Found by the PL-528 run and review (2026-12-06). When the project counts agent time, the plan strip says "done on day 90" and labels its axis and its Days column "day", although the numbers are minutes of agent time.

## Desired behavior

With agent time, the plan strip names its unit as minutes throughout: the finish line, the axis and the column heading, as in "done after 90 min".

## Definition of done

```gherkin
Scenario: The plan strip names minutes when the project counts agent time
  Given a project that counts agent time
  And a plan whose last item ends at 90 minutes
  When the person opens the Backlog step
  Then the plan strip says "done after 90 min"
  And its axis and column heading say min, not day
```
