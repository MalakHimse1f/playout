# PL-143: Older projects' .gitignore drops settled reports and taken updates from Git

Bug
Category: Serious bugs
Parent: PL-085
Serves: Better tools
Changes: flow repository gitignore

## Current behavior

Since PL-085 answered reports move to `.playout/reports/settled/` and taken updates to `.playout/updates/taken/`. A `.gitignore` written before PL-085 has `/reports/*` and `/updates/*`, which ignore those folders, so moved files leave Git entirely (committed ones show as deleted) and `acceptTracking` (`src/server/repository.js` ~450) never rewrites an existing `.gitignore`. `docs/REPOSITORY-FORMAT.md` (~118) calls these files canonical. Found by the PL-085 run and review, 2026-12-05.

## Desired behavior

Projects with an older `.gitignore` are offered the updated rules, so settled and taken files are tracked as the format says.

## Definition of done

```gherkin
Scenario: Project from before PL-085
  Given a project's .gitignore was written before PL-085
  When a report is answered and moves to settled
  Then Playout offers the updated ignore rules, and after accepting, Git tracks the moved file
```
