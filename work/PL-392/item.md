# PL-392: The project's feature list doesn't flag gaps opened before engineering references were pinned

Bug
Category: Minor bugs
Parent: PL-177
Serves: Better tools
Changes: Project/feature list

## Current behavior

Found by the PL-177 run and review (2026-12-06). A gap opened before PL-076 is flagged only in its own work-order panes, not in the project's feature list.

## Desired behavior

The feature list marks such gaps with the same note text.

## Definition of done

```gherkin
Scenario: Older gap in the feature list
  Given a gap child opened before engineering references were pinned
  When I open the project page
  Then its row says it has no pinned engineering context
```
