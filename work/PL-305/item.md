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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a repository whose top lies outside the project folder counts as the project's only when its last commit holds the code folder's files (git can read `HEAD:./` there). A home folder kept in git that never committed the project stays "not under git", as before. One function, `repoTop` in src/server/repo-guard.js, decides it for the build's guard, the build panel and the work trees alike.

Decided 2026-12-06 by the reviewer for Lane (Lane may change it): a repository whose top is the person's home folder, or a folder that holds it, never counts by that rule, even when it has the code folder's files committed (a `git add .` there once). Its work tree would hold the whole home folder, and the build panel would read every file in it.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the work tree is of the whole larger repository, made from its last commit, and the agents, checks and setup run in the code folder's place inside it (for example `<work tree>/packages/app`). The saved stop branch and the merge are of that repository; the builders may change other packages in the work tree, and those changes go on the same branch. Playout's `.playout` folder inside the package is left out of the owner's snapshot as before.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): no new screen or words. The build panel already names the branch, and the work tree view already names the repository, so a monorepo package now reads like any other folder under git. Builds from the phone still refuse a folder that is not the top of its repository, out loud; that is left for its own item.

## Definition of done

```gherkin
Scenario: Build a monorepo package
  Given a project whose code folder is packages/app inside a larger git repository
  When the owner builds a slice and stops it after the builders changed files
  Then the builders' changes are on a saved branch
  And the owner's folder is unchanged
```
