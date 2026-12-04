# PL-056: Adopt existing projects with a consent-first migration

Enhancement

## Desired behavior

Depends on: PL-050 done. Runs before or alongside PL-051 to PL-054. PL-055 waits on it so the phone app has the same adoption flow. Where several folders are adopted, it uses the answers to PL-029 and PL-030 if they are decided by then.

When the owner adds one or several existing repositories or code folders, each with its label, Playout reads their planning material (BACKLOG files, roadmaps, TODOs, docs, issue lists, READMEs and other planning files) and proposes one structure in the format from PL-049. Nothing changes until the owner says so. The owner chooses one primary backlog for all folders or a backlog in each repository. Desktop and phone show the same proposal and results; on the phone it uses drawers and sections that collapse, and the Mac does every write.

```gherkin
Scenario: Propose a structure
  Given the owner adds two labeled folders that hold a roadmap, TODO comments and a README with open work
  When Playout reads them
  Then it proposes one backlog in the shared format and lists each file as created, moved, rewritten or left alone, with a preview or diff of each

Scenario: Nothing changes without permission
  Given a proposal is shown
  When the owner has not yet accepted it
  Then no file in any folder has changed

Scenario: Accept some
  Given a proposal with several changes
  When the owner accepts some, declines others and postpones the rest
  Then only the accepted changes are made, and the postponed ones are offered again later

Scenario: Keep originals and undo
  Given the owner accepted changes that move or rewrite files
  When the changes are made
  Then nothing is deleted or overwritten without that change's explicit consent, the originals are kept, and Undo puts every folder back as it was

Scenario: Material that does not fit
  Given planning material that cannot be mapped to the format
  When the proposal is made
  Then that material stays where it is and is listed as left alone with the reason

Scenario: Recovery commit
  Given accepted changes in a git repository
  When Playout offers a commit to recover from
  Then it asks for that commit separately, and no commit is made without that consent

Scenario: No planning history
  Given a folder with no planning material
  When it is adopted
  Then Playout offers an empty backlog skeleton and creates it only after the owner approves

Scenario: Same on desktop and phone
  Given a proposal open on desktop Playout and on the phone app
  When the owner accepts a change on either
  Then the Mac makes the change and both show the same result
```

## Desired user experience and UI

A review screen opened after adding folders. It shows the proposed structure, then one row per file marked Created, Moved, Rewritten or Left alone, each opening a preview or a diff. Choices per row and for all: Accept, Decline, Postpone. A summary says what will change before the owner confirms, a placement choice sets one primary backlog or one per repository, and Undo stays available afterwards. A separate prompt asks about a recovery commit. On the phone the same screen uses a drawer for each file and sections that collapse. Uses Playout's design tokens and motion in both themes. See wireframe.html.

## Definition of done

```gherkin
Scenario: No data lost on real repositories
  Given disposable copies of real repositories, including Playout and ShapeShiftr2 with its legacy planning files
  When each is adopted with all changes accepted and then undone
  Then every original planning file is present and unchanged after Undo, and every accepted item is in the new backlog
  And the real repositories are never touched

Scenario: Decline everything
  Given a disposable copy with planning material
  When the owner declines every change
  Then no file in it has changed and git shows no difference

Scenario: Several folders
  Given two labeled folders adopted together
  When the owner picks a primary backlog and then a backlog per repository
  Then each choice produces the layout it names and both pass the checker from PL-050

Scenario: Test without touching real work
  Given stand-in agents and disposable copies
  When the work is verified on desktop and at phone width in light and dark
  Then the tests pass and screenshots show the review on both
  And no real project, paid agent run or the demo on port 4747 is used or restarted without Lane's say

Scenario: Pass the panel and Lane's review
  Given the implementing orchestrator presents the finished work and its evidence to three judges: GPT-6.2 sol at high effort, Opus at medium effort and Opus at high effort
  When each judge reviews whether it is easy to use, matches Playout's design and animation, and is reliable for people and agents
  Then each of those three criteria receives at least two approvals
  And the full panel judges again after any change
  And Lane reviews it before it is marked done
```
