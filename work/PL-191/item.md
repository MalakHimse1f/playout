# PL-191: Standalone feature pages show the feature id in the crumb

Bug
Category: UI/UX
Parent: PL-182
Serves: Better tools
Changes: Feature page/crumb

## Current behavior

On standalone feature pages such as the concepts canvas (`/p/<project>/f/<feature>/concepts`), the crumb shows the feature id (`daily-ledger`) instead of its title. Found by the PL-182 run, 2026-12-05.

## Desired behavior

The crumb shows the feature's title, as the step pages do.

## Definition of done

```gherkin
Scenario: Title in the crumb
  Given a feature titled "Daily ledger" with id daily-ledger
  When I open its concepts canvas
  Then the crumb reads "Daily ledger"
```
