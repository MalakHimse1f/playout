# PL-215: Make a backlog sets up the project folder on the person's machine and shows where it goes

Enhancement

## Desired behavior

Lane, 2026-12-05: "When on the step that turns it into a backlog, something important is it needs to setup the project folder on the user's machine so it can create the backlog, and have a place to work. I think there should be a display showing where it's going to be stored."

A concept usually starts in a project with no code folder. Before Write backlog, Playout makes sure the project has a real folder on the person's machine: when it has none, it proposes one (a sensible default from the project's name under the person's usual projects place), shows the full path plainly, and lets the person change it with the system folder picker or by typing. Write backlog then creates the folder (with Git initialised, BACKLOG.md and work/), links it to the project as its code folder, and writes the items there. A project that already has a folder shows that path, read-only, so the person always sees where the backlog lands. Nothing is created until the person writes the backlog; an existing non-empty folder is used only after the person confirms it.

```gherkin
Scenario: A concept with no folder gets one when its backlog is written
  Given a project with no code folder and a concept with a demo
  When I open Make a backlog
  Then I see "Saved to" with a proposed folder path and a Change button
  When I select Write backlog
  Then the folder exists with BACKLOG.md, work/ and a Git repository
  And the project opens that folder as its code folder
```

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): Playout had no default projects place, so the proposal is ~/Projects/<slug> (%USERPROFILE%\Projects\<slug> on Windows), with <slug> the project's own folder name in Playout's home; when that folder already has files the next free <slug>-2 … <slug>-9 is proposed instead.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): Attaching the folder means saving it as the project's first code folder (its full path in .playout/local.json, as Settings does), under the label the project's backlog already went by, so links to its items keep working. The project's .playout/ stays in Playout's home: Playout has no move of a project's own files, and that would change the project's id. A project that lives in Playout's home now keeps its backlog in its first code folder; the BACKLOG.md and work/ an earlier Make a backlog left in Playout's home move into the new folder at Write backlog, each only when the folder has none of its own.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): Write backlog makes missing parent folders too (~/Projects may not exist yet), runs git init only when the folder has no .git, and commits nothing. Every item is checked before any folder is made, and when Git cannot be set up a folder Playout just made is removed again.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): A folder is refused when it is not a full path (~/ is read as the home folder), is a disk's top, the home folder or a folder above it, holds Playout's own home, is a system folder (Windows, Program Files, ProgramData; /System, /Library, /usr, /etc, /var and the like, except under the home or temporary folder), is a link, or is inside a folder that is a link (writeTarget). Every write inside it goes through writeTarget from the folder's real path, so a work/ that is a link out is refused too.

Decided 2026-12-05 by the PL-215 reviewer for Lane (replaces naming the spec "in Playout"; Lane may change it): the folder is a place to work, so when the concept's spec is outside it (a project that lived in Playout's home), Write backlog copies the spec and the concept's screens into docs/<concept>/ (spec.md, screens/<id>.html, the concept folder's own layout) and each item names them by their paths from the folder's root ("spec `docs/runway/spec.md`, screens `docs/runway/screens/`"). docs/ rather than the item folders: several items share one spec, and an item's folder is deleted when it is done while the spec is still needed. A docs/<concept>/ holding exactly the same files is used again; otherwise the next free docs/<concept>-2/ … is made, so nothing is overwritten. No path of this machine enters the repository.

Decided 2026-12-05 by the PL-215 reviewer for Lane (Lane may change it): everything Write backlog needs of a chosen folder (no link at BACKLOG.md, work/ or docs/, a BACKLOG.md it can add to, and no backlog of its own when Playout kept an earlier one for the project) is checked before Git is set up or the folder is linked, so a refused folder is left as it was. An earlier backlog moves only whole: a folder that already has a BACKLOG.md or work/ is refused (409, reason "backlog-there") while Playout keeps one, rather than split the two.

## Desired user experience and UI

In the Make a backlog panel, above the item list: a "Saved to" line with the folder icon, the full path in monospace (shortened in the middle when long, full path on hover), and a Change button. When the folder is new, a quiet note says "Playout creates this folder when you write the backlog." Choosing an existing folder with files asks once before using it. After writing, the toast says where it went and offers Open folder. See wireframe.html.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): Change opens a text field for the path; there is no system folder picker yet, because a browser cannot hand a folder's path to the page and Playout has no native picker. Filed as a candidate.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): The yes for a folder with files is asked inside the same sheet ("<path> already has files. Use it for this backlog? …" with Use this folder and Choose another), not a second dialog. The server refuses such a folder without the yes, so nothing is written on cancel whatever the page does.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): Open folder in the toast asks the server to open the project's folder in this machine's file manager (Explorer, Finder, xdg-open); it takes no path from the page. A visitor's toast keeps Open the backlog. The path is shortened in the middle to 40 characters so the folder's own name always shows.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): Only the owner may set up the folder: for a project with none, Write backlog by anyone else is refused (403). Visitors are told only the folder's name.

## Definition of done

```gherkin
Scenario: Path is shown before writing
  Given a project with no code folder
  When I open Make a backlog
  Then a "Saved to" path is shown with a Change button
  And nothing is created on disk yet

Scenario: Folder is created on write
  Given the proposed folder does not exist
  When I select Write backlog
  Then the folder is created with Git, BACKLOG.md and work/<ID>/ for each item
  And the project lists it as its code folder

Scenario: Existing folder
  Given a project that already has a code folder
  When I open Make a backlog
  Then its path is shown and the backlog is written there

Scenario: Non-empty folder needs a yes
  Given I change the path to a folder that already has files
  When I select Write backlog
  Then Playout asks before using it, and writes nothing if I cancel
```

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): The scenarios are covered by test/http/backlog-folder.test.js with fake agents, and were checked once with a real Claude Code run (Opus, high) on a disposable home and folder.
