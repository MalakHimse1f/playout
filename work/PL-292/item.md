# PL-292: Long feature names on the project page are cut off with no way to read them

Bug
Category: UI/UX
Parent: PL-162
Serves: Better tools
Changes: Project page/feature list

## Current behavior

Found by the PL-162 review (2026-12-05). At 800 and 1440 px long feature names on the project page end in "…" and there is no tooltip or other way to see the full name.

## Desired behavior

A cut-off feature name can be read in full, on hover and for keyboard and screen reader users.

## Definition of done

```gherkin
Scenario: A long feature name
  Given a feature whose name does not fit its column
  When I hover or focus its row
  Then the full name is shown
  And a screen reader reads the full name
```
