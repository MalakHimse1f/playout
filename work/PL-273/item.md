# PL-273: Records changed early in slice 2 before PL-265 still show Layout

Bug
Category: Minor bugs
Parent: PL-265
Serves: Better tools
Changes: Project page/feature list

## Current behavior

Found by the PL-265 review (2026-12-05). Before PL-265, a fact or concept change in a fresh slice 2 replaced the screens' `next-round` mark with `fact-changed` or `concept-settings-changed`. Such records still show Layout on the project page until they are laid out again.

## Desired behavior

A record whose screens were drawn for an earlier slice reads as not laid out for this slice, whatever mark a later change left.

## Definition of done

```gherkin
Scenario: An older record with a fact change in slice 2
  Given slice 2 started before PL-265 and a fact changed before its relayout
  When I open the project page
  Then the feature does not show Layout as its current step
```
