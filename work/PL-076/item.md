# PL-076: Gap child mixes live engineering context into its pinned parent context

Bug

## Current behavior

Since PL-019 a gap child pins its parent release's profile revision. Three gaps remain (found by the PL-019 review, 2026-12-04):
- The parent's engineering references that apply to the gap's order are not carried over to the child.
- The child's engineering records also mix in live `project.settings.engineeringRecords` (`engineering-refs.js` ~82).
- If the pinned revision can't be read, the child silently falls back to the current profile and re-pins to it.

## Desired behavior

A gap child works from the parent release's engineering context, and a missing pinned revision is reported instead of silently replaced.

## Definition of done

```gherkin
Scenario: Engineering context on a gap
  Given a released order has engineering references for its scenario
  When the owner opens a gap and the project's engineering settings later change
  Then the child uses the parent's references and records, not the changed settings

Scenario: Pinned revision missing
  Given a gap child is pinned to a profile revision that can no longer be read
  When one of its stages runs
  Then the stage stops and names the missing revision instead of using the current profile
```
