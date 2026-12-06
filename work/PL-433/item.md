# PL-433: Wireframe styles in the item reader may not load for visitors on another machine

Bug
Category: Moderate bugs
Parent: PL-206
Serves: Better tools
Changes: Project page/backlog list

## Current behavior

Found by the PL-206 run and review (2026-12-06). The item-files route needs the session cookie, so a wireframe's relative styles inside the reader rely on `allow-same-origin`. This is untested for visitors on another machine.

## Desired behavior

A visitor who can see the Backlog list sees the wireframe with its styles, and a test covers it.

## Definition of done

```gherkin
Scenario: Visitor opens an item
  Given a visitor on another machine can see the project's Backlog list
  When they open an item with a wireframe
  Then the wireframe shows with its styles
```
