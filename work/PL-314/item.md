# PL-314: The build panel and guard are slow on a large monorepo

Bug
Category: Minor bugs
Parent: PL-305
Serves: Better tools
Changes: Backlog/build dialog

## Current behavior

Found by the PL-305 review (2026-12-06). For a code folder inside a larger repository, the build panel counts uncommitted files across the whole repository and reads all its untracked files on every load, and `repoTop` runs git synchronously with a 120 s timeout per call on every panel read and guard, which can freeze the server.

## Desired behavior

The panel looks only at the code folder's own files, and repository checks run without blocking the server, with a short timeout.

## Definition of done

```gherkin
Scenario: A large monorepo
  Given a code folder inside a repository with 50,000 untracked files elsewhere
  When I open the build dialog
  Then it opens within a second
  And other requests are answered meanwhile
```
