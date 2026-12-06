# PL-266: A feature that is not a concept never shows Spec as its current step

Bug
Category: Moderate bugs
Parent: PL-145
Serves: Better tools
Changes: Project page/feature list

## Current behavior

Found by the PL-145 review (2026-12-05). A feature that is not a concept never reaches Spec on the project page. When the playbook skips Layout and Backlog, it stays on Scope until hand-off.

## Desired behavior

A feature with a written spec shows Spec as its current step, whatever its kind and whichever steps the playbook skips.

## Definition of done

```gherkin
Scenario: Playbook skips Layout and Backlog
  Given a feature that is not a concept and a playbook that skips Layout and Backlog
  And its spec is written
  When I open the project page
  Then its current step is Spec
```
