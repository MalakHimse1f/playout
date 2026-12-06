# PL-420: Merge and discard refusals log local paths that the phone key can read

Bug
Category: Moderate bugs
Parent: PL-154
Serves: Better tools
Changes: Backlog/phone builds

## Current behavior

Found by the PL-154 run and review (2026-12-06). Discard and merge refusals (409) are written to the refusals log with local paths and file names, and anyone with the phone key can read that log through `GET /api/builds/refused`.

## Desired behavior

Refusals are logged in plain words with file names relative to the project, never local paths.

## Definition of done

```gherkin
Scenario: Read refusals with the phone key
  Given a merge was refused because of a file in the owner's folder
  When the phone reads the refusals
  Then no entry contains a local path
```
