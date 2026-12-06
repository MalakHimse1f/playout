# PL-199: Turn an accepted refactor into backlog items

Enhancement
Category: New features
Serves: Better tools
Changes: Refactor board/accept actions

## Desired behavior

Asked by Lane, 2026-12-05 10:15 (stylized layouts; UI research and refactor; send refactor to backlog). Built on the Windows desktop (DESKTOP-AM157V8) and merged back on the Mac.

When the person accepts the refactor, **Make backlog items** turns it into backlog items using the same sizing and work splitting as any feature (Scope allowance, slices and work orders, `src/core/sizing.js`, Backlog step). The backlog format and Backlog step do not change; the refactor only feeds them, so its items look and behave like any other feature's. Each item links back to the board section and wireframes it came from.

```gherkin
Scenario: Accept and make backlog items
  Given an accepted refactor of onboarding
  When I choose Make backlog items
  Then backlog items are made with the usual sizing and work splitting
  And each links to the part of the board it came from
```

## Desired user experience and UI

On the board: **Accept refactor** then **Make backlog items** (disabled until accepted). The result opens the existing Backlog step for that feature. See wireframe.html.

## Definition of done

```gherkin
Scenario: Accept and make backlog items
  Given an accepted refactor of onboarding
  When I choose Make backlog items
  Then backlog items are made with the usual sizing and work splitting
  And each links to the part of the board it came from

Scenario: Not before acceptance
  Given a refactor that is not accepted
  Then Make backlog items is unavailable
```
