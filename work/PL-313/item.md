# PL-313: A monorepo owned by another account is silently built in place

Bug
Category: Moderate bugs
Parent: PL-305
Serves: Better tools
Changes: flow builds

## Current behavior

Found by the PL-305 review (2026-12-06). If git refuses a repository because another user account owns it (dubious ownership), a code folder inside it reads as "not under git" and is built in place with no stop recovery, without saying why.

## Desired behavior

When git refuses the repository, the build panel says so and how to fix it, and does not build in place.

## Definition of done

```gherkin
Scenario: Repository owned by another account
  Given git refuses the repository that holds the code folder for its ownership
  When I open the build dialog
  Then it says git refuses the repository and how to allow it
  And the build does not run in place
```
