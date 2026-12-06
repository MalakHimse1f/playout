# PL-199: Turn an accepted refactor into backlog items

Enhancement
Category: New features
Parent: PL-528
Serves: Better tools
Changes: Refactor board/accept actions

## Desired behavior

Asked by Lane, 2026-12-05 10:15 (stylized layouts; UI research and refactor; send refactor to backlog). Built on the Windows desktop (DESKTOP-AM157V8) and merged back on the Mac.

When the person accepts the refactor, its spec and refactored wireframes (PL-198) become the source for backlog items, sized and split like any feature's (Scope allowance, slices and work orders, `src/core/sizing.js`). Accept refactor opens the feature's Backlog step, where PL-528 proposes its items. Its items look and behave like any other feature's. Each item links back to the board section and wireframes it came from.

```gherkin
Scenario: Accept and reach the Backlog step
  Given a refactor of onboarding with a spec and refactored wireframes
  When I choose Accept refactor
  Then the feature's Backlog step opens with its proposed items
  And each links to the part of the board it came from
```

## Desired user experience and UI

On the board: **Accept refactor**. Accepting opens the feature's Backlog step with the proposal on its item list. Each proposed item shows a link back to its board section. See wireframe.html.

## Definition of done

```gherkin
Scenario: Accept and reach the Backlog step
  Given a refactor of onboarding with a spec and refactored wireframes
  When I choose Accept refactor
  Then the feature's Backlog step opens with its proposed items
  And items are sized and split like any feature's
  And each links to the part of the board it came from

Scenario: Not before acceptance
  Given a refactor that is not accepted
  When its Backlog step opens
  Then no items are proposed
```
