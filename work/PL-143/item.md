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

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a `.playout/.gitignore` counts as written by an older Playout only when it is, byte for byte (line endings and a byte order mark aside), one of the texts an earlier Playout offered, kept in `src/core/project-gitignore-history.js`. Any other text is a person's: it is not offered the update and consent never replaces it; Playout does not merge the new rules into an edited file.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the offer is a note on the project page while the file is older, and a line in the Backlog step's slice summary once the feature has answered a report or taken an update. "Review the update" shows the file against the updated rules, line by line; only "Update .gitignore" writes it. There is no dismiss: the note stays until the file is updated or edited. Playout commits nothing and runs no Git command; the person commits.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): adopting folders is unchanged. It offers the `.gitignore` only where there is none; an adopted project with an older one is offered the update on its project page.

## Definition of done

```gherkin
Scenario: Project from before PL-085
  Given a project's .gitignore was written before PL-085
  When a report is answered and moves to settled
  Then Playout offers the updated ignore rules, and after accepting, Git tracks the moved file
```
