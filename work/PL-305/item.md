# PL-305: A code folder inside a larger repository is built in place with no stop recovery

Bug
Category: Serious bugs
Parent: PL-034
Serves: Better tools
Changes: flow builds

## Current behavior

Found by the PL-034 review (2026-12-06). A code folder that sits inside a git repository whose top lies outside the project folder (a monorepo package, say) is treated as "not under git". It is built in place in the owner's folder, and Stop saves nothing and puts nothing back, so unfinished builder changes mix with the owner's work.

## Desired behavior

Such a folder is recognised as under git and built in its own work tree like any other, so Stop saves the builders' changes and leaves the owner's folder untouched.

## Definition of done

```gherkin
Scenario: Build a monorepo package
  Given a project whose code folder is packages/app inside a larger git repository
  When the owner builds a slice and stops it after the builders changed files
  Then the builders' changes are on a saved branch
  And the owner's folder is unchanged
```
