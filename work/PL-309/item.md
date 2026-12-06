# PL-309: A phone build of a monorepo package is refused as not a repository top

Bug
Category: Moderate bugs
Parent: PL-305
Serves: Better tools
Changes: flow phone builds

## Current behavior

Found by the PL-305 run and review (2026-12-06). Since PL-305 a code folder inside a larger repository builds in its own work tree from the desktop, but a phone build of it is still refused with "is not the top of a Git repository" (`backlog-builds.js`).

## Desired behavior

Phone builds use the same repository rule as desktop builds, so a monorepo package gets a work tree.

## Definition of done

```gherkin
Scenario: Phone build of packages/app
  Given a project whose code folder is packages/app inside a larger git repository
  When the owner starts a build from the phone
  Then the build runs in its own work tree
```
