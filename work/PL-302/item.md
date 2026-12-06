# PL-302: Ask's questions and changes about a concept vanish in a new tab

Bug
Category: Moderate bugs
Parent: PL-202
Serves: Better tools
Changes: Ask/concept log

## Current behavior

Found by the PL-202 run (2026-12-05). Ask's questions and changes about a concept live only in the current browser tab's storage, so a new tab or another device shows none of them. Since PL-202 only the latest change gets an entry back, rebuilt from `previous/change.json`.

## Desired behavior

A concept's Ask log is kept with the project, so every tab and device shows the same questions and changes.

## Definition of done

```gherkin
Scenario: Open Ask in a new tab
  Given I asked two questions and made one change on a concept
  When I open Ask on that concept in a new tab
  Then the two questions and the change are listed
```
