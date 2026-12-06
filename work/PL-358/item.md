# PL-358: The note about a question file names BACKLOG.md instead of the folder in multi-folder projects

Bug
Category: Minor bugs
Parent: PL-168
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-168 run and review (2026-12-06). The reason Decide gives for a question file that stays Open names "BACKLOG.md" rather than the folder label in projects with several folders.

## Desired behavior

The note names the folder's label (for example "server backlog") when the project has several folders.

## Definition of done

```gherkin
Scenario: Two folders
  Given a project with folders app and server links a decision to server's D-01
  When the file can't hold the answer
  Then Decide's note names server, not just BACKLOG.md
```
