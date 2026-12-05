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

## Desired user experience and UI

In the Make a backlog panel, above the item list: a "Saved to" line with the folder icon, the full path in monospace (shortened in the middle when long, full path on hover), and a Change button. When the folder is new, a quiet note says "Playout creates this folder when you write the backlog." Choosing an existing folder with files asks once before using it. After writing, the toast says where it went and offers Open folder. See wireframe.html.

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
