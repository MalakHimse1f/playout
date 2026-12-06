# PL-265: After the next round starts, the project page shows Layout for a slice not laid out again

Bug
Category: Serious bugs
Parent: PL-145
Serves: Better tools
Changes: Project page/feature list

## Current behavior

Found by the PL-145 review (2026-12-05). When the next round starts, the previous slice's layout is kept on the record, so the project page says Layout (Spec for a concept) for the new slice although it has not been laid out. This predates PL-145.

## Desired behavior

The current step reflects the current slice: a new slice shows the step it has actually reached.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the screens kept from the slice before stay on the record for the new layout to start from, and `currentStep` counts Layout (and Spec for a concept) only once the current slice is laid out again (`laidOutThisSlice` in `src/core/record.js`, read from the `next-round` mark `startNextRound` already leaves). A later fact or concept change in that slice keeps the mark instead of overwriting it. A layout of the same slice that waits for new choices still counts as Layout, so editing a choice does not move a slice-1 feature back on the project page.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a new slice shows the furthest earlier step it holds: Scope, since what waited was already decided and priced, or Visual when a visual direction is kept, as the app's direction is not chosen again each slice. The feature page needs no change here: its Layout step already reads "needs you" for the old screens; which step it opens on is PL-262.

## Definition of done

```gherkin
Scenario: Slice 2 just started
  Given slice 1 was laid out and handed off
  And the next round has just started
  When I open the project page
  Then the feature does not show Layout or Spec as its current step
```
