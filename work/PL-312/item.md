# PL-312: Hand-off instructions for a monorepo package name only the work tree top

Bug
Category: Moderate bugs
Parent: PL-305
Serves: Better tools
Changes: flow agent hand-off

## Current behavior

Found by the PL-305 review (2026-12-06). The hand-off instructions name only the top of the work tree, not the package folder inside it, so another harness may run the checks at the monorepo root.

## Desired behavior

The hand-off names the folder to work and run checks in.

## Definition of done

```gherkin
Scenario: Hand off a monorepo package order
  Given a project whose code folder is packages/app inside a larger git repository
  When the owner copies an order's hand-off
  Then it says to work and run checks in packages/app inside the work tree
```
