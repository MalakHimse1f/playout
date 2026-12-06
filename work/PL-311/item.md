# PL-311: The build dialog names the package folder as the repository

Bug
Category: UI/UX
Parent: PL-305
Serves: Better tools
Changes: Backlog/build dialog

## Current behavior

Found by the PL-305 run (2026-12-06). For a code folder inside a larger repository, the build dialog's "Repository" line shows the package folder, not the top of the repository the work tree is made from.

## Desired behavior

The dialog names the repository top and the folder inside it the builders work in.

## Definition of done

```gherkin
Scenario: Build dialog for packages/app
  Given a project whose code folder is packages/app inside a larger git repository
  When I open the build dialog
  Then it names the repository and says builders work in packages/app
```
