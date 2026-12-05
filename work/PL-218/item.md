# PL-218: Backlog folder edge cases: nested repos, other projects' folders, Windows names, partial moves and no folder picker

Bug
Category: Minor bugs
Parent: PL-215
Serves: Better tools
Changes: flow concept backlog folder

## Current behavior

Since PL-215 (review 2026-12-05): only the folder's immediate parent is checked for a link; Playout's home is compared by typed path, not real path (/var vs /private/var); on macOS Open folder runs `open <dir>`, so a folder named *.app launches; a folder inside another repository gets a nested git init; a failed git init leaves the parent folders it made; `confirm` is a plain true/false not tied to the folder agreed to; a folder that is already another project's code folder is accepted; Windows names like NUL, CON, trailing dots or ':' give a raw 500; a missing linked folder gives a 500; a move that fails partway leaves the project linked with part of the backlog behind; the working prototype (app/) is not copied into docs/; a home reached through a link (Fedora /var/home) is refused as a system folder; visitors can learn whether the proposed folder exists. Change is a text field only: there is no system folder picker. The project's own .playout settings stay in Playout's home.

## Desired behavior

Every ancestor is checked by real path; Open folder reveals rather than launches; nested repositories are detected and asked about; confirm names the folder; folders already used by another project are refused; bad Windows names get a clear 400; a missing folder says so; a failed move rolls back; app/ is copied with the spec; Change offers the system folder dialog of the machine running Playout.

## Definition of done

```gherkin
Scenario: Folder inside another repository
  Given I choose a folder inside an existing Git repository for a new backlog
  When I select Write backlog
  Then Playout says the folder is inside another repository and asks before using it
  And no nested repository is created if I cancel
```
