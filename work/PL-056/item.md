# PL-056: Adopt existing projects with a consent-first migration

Enhancement

## Desired behavior

Depends on: PL-049 then PL-050 done and merged. This is the next item to build after them, ahead of PL-051 to PL-054. PL-055 waits on it so the phone app has the same adoption flow. Filed only for now: nothing starts before PL-048 has merged. Where several folders are adopted, it uses the answers to PL-029 and PL-030 if they are decided by then.

In the new-project flow the owner adds one or several existing, labeled codebases. Playout reads each one's planning material (BACKLOG files, roadmaps, TODOs, docs, issue lists, READMEs and other planning files) without changing any of it, then proposes the project's initial settings and the standard project and backlog structure in the format from PL-049. Reading stays read-only. Nothing changes until the owner says so, and the proposal creates new files by default: it moves or rewrites an existing file only when the owner has been shown that change and approved it as part of the structure plan, always with the original kept and Undo available. The owner chooses one primary backlog for all folders or a backlog in each repository.

Setting up the project and importing items are two separate questions. Playout asks for consent to create the structure first. It then asks, on its own, whether to import items from the existing material into the Playout backlog. If the answer is no, setup still goes ahead once the owner approves it.

If the answer is yes, Playout offers only items that are clearly unstarted. It previews what would be copied or merged, lets the owner select some or all, removes duplicates, and copies or merges the chosen entries into the unified backlog with the unstarted status from the shared contract (settled in PL-049), ready to start, with fresh decisions and layouts. Items that are in progress, finished or of unclear status, items the owner declined and all the original source material stay where they were, in their original context. Every exclusion is listed with its reason. Desktop and phone show the same proposal and results; on the phone it uses drawers and sections that collapse, and the Mac does every write.

```gherkin
Scenario: Propose settings and structure
  Given the owner adds two labeled folders that hold a roadmap, TODO comments and a README with open work
  When Playout reads them
  Then it proposes the project's initial settings and one backlog in the shared format, and lists each file as created, moved, rewritten or left alone, with a preview or diff of each, where a move or rewrite appears only if the structure plan includes it

Scenario: Reading changes nothing, and moves are never the default
  Given the owner has added folders and Playout has read their planning material
  When the owner has not yet accepted anything
  Then no file in any folder has changed, including the planning files it read
  And no move or rewrite is proposed unless the structure plan names it

Scenario: Structure and import are asked separately
  Given the owner accepts the proposed settings and structure
  When Playout moves on
  Then it asks on its own whether to import items into the Playout backlog, and accepting the structure does not count as a yes

Scenario: Only clearly unstarted items are offered
  Given material with unstarted, in-progress, finished and unclear-status items
  When the owner says yes to importing
  Then only the clearly unstarted items are offered, and each other item is listed as excluded with its reason

Scenario: Preview, select and deduplicate
  Given offered items, some of which appear in more than one folder
  When the preview opens
  Then it shows what would be copied or merged into the new backlog, each duplicate once with all its sources, and the owner can select some or all items

Scenario: Imported items start fresh
  Given the owner imports selected items
  When the import is made
  Then each is in the unified backlog with the shared contract's unstarted status and its decisions and layouts empty, and its source file stays as it was, in its original place

Scenario: Everything else stays put
  Given in-progress, finished, unclear and declined items, and the original planning files
  When the import is made
  Then none is moved, rewritten, deleted or marked, and the exclusions and reasons remain visible

Scenario: No import
  Given the owner answers no to importing
  When the owner approves the proposed structure
  Then the project is set up with no items imported, and importing can be offered again later

Scenario: Accept some
  Given a proposal with several changes
  When the owner accepts some, declines others and postpones the rest
  Then only the accepted changes are made, and the postponed ones are offered again later

Scenario: Keep originals and undo
  Given the owner accepted changes that create, move or rewrite files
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

A flow opened from the new-project screen after folders are added, in this order: add folders with a label each and a placement choice; a proposal of initial settings and structure, one row per file marked Created, Moved, Rewritten or Left alone, each opening a preview or a diff, where Moved and Rewritten appear only if the structure plan includes them; a separate question on whether to import items; an import preview listing the clearly unstarted items with a checkbox each, Select all and Select none, duplicates shown once with their sources, and an Excluded section that gives each item's reason; a summary of what will change; then the recovery commit prompt. Choices per row and for all: Accept, Decline, Postpone. Undo stays available afterwards. Saying no to the import question skips straight to the summary. On the phone the same screens use a drawer for each file or item and sections that collapse. Uses Playout's design tokens and motion in both themes. See wireframe.html, an unstyled grayscale sketch.

## Definition of done

```gherkin
Scenario: No data lost on real repositories
  Given disposable copies of real repositories, including Playout and ShapeShiftr2 with its legacy planning files
  When each is adopted with all changes accepted and then undone
  Then every original planning file is present and unchanged after Undo, and every item the owner chose to import is in the new backlog
  And the real repositories are never touched

Scenario: Import keeps what it should not take
  Given disposable copies with in-progress, finished, unclear and duplicated items
  When the owner imports some of the unstarted items and declines the rest
  Then only the chosen items are in the backlog, once each, and every other item and every source file is unchanged and its exclusion is listed with a reason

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
