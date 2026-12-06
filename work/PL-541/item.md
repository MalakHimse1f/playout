# PL-541: In days or points a feature's items add up to more than Scope's size for the slice

Bug
Category: Moderate bugs
Parent: PL-222
Serves: Better tools
Changes: Backlog/item list

## Current behavior

Found by the PL-222 run and review (2026-12-06). When the team counts in days or points, a feature item's size on the Backlog step is the sum of its work orders, foundation orders included, so the items do not add up to Scope's size for the slice (for example 9 points against Scope's 8). In agent time each item's size is its share of Scope, and the items do add up.

## Desired behavior

In every unit the team counts in, a feature's items add up to Scope's size for the slice, as they do in agent time.

## Definition of done

```gherkin
Scenario: Items in points add up to Scope's size
  Given a team that counts in points and a slice Scope sizes at 8 points
  When the Backlog step proposes the slice's items
  Then the items' sizes add up to 8 points
```
