# PL-518: On the Brief at 1440 px the top bar breaks the project name mid-word

Bug
Category: UI/UX
Parent: PL-396
Serves: Better tools
Changes: Top bar/breadcrumbs

## Current behavior

Found by the PL-396 run and review (2026-12-06). On the Brief page at 1440 px the top bar breaks the project name mid-word ("Habi / ts").

## Desired behavior

The project name in the top bar stays whole on one line, or is shortened with an ellipsis, and is never broken mid-word.

## Definition of done

```gherkin
Scenario: The project name stays whole at 1440 px
  Given a project named "Habits" with a feature open on the Brief
  When the page is 1440 px wide
  Then the top bar shows "Habits" on one line
```
