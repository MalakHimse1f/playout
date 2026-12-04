# PL-050: Save Playout projects in the shared repository format

Enhancement

## Desired behavior

Depends on: PL-049 done (contract agreed by Lane). PL-051, PL-052, PL-053, PL-054 and PL-056 wait on this item.

Playout reads and writes its own backlog and every project by the contract from PL-049, so desktop Playout, the phone app and agents save the same repository files. Existing projects move over without loss, a fresh checkout restores a project, and edits made outside Playout show up and never get overwritten. Use Playout's existing refresh and conflict messages.

```gherkin
Scenario: Move an existing project without loss
  Given a throwaway copy of a project made before this change, with features at every step, chosen options, own answers, notes, layouts, specs, orders and cost history
  When Playout opens it
  Then every feature, choice, note, drawing, spec, order and cost summary reads the same as before
  And opening it again changes nothing

Scenario: Restore from a fresh checkout
  Given a project committed by the contract and cloned to a new folder on a Mac with no Playout home folder
  When the folder is added to Playout
  Then its features, decisions, layouts and specs show as they were
  And generated files are rebuilt and missing local-only files are reported as absent, not as errors

Scenario: See an outside edit
  Given Playout shows a backlog item, decision or feature
  When an agent or editor changes its file
  Then Playout shows the change within two seconds without a reload

Scenario: Never overwrite a newer file
  Given a file changed on disk after Playout read it
  When Playout saves its own change to that file
  Then the save is refused, the newer file is kept, and the unsaved change is kept and shown
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Round trip on every sample
  Given every sample and test project in throwaway folders
  When each is moved, saved, cloned fresh and opened again
  Then the tests show no data lost and every file matches the contract

Scenario: Playout's own backlog
  Given this repository's BACKLOG.md and work folders
  When node work/check.mjs runs
  Then it checks the agreed format, including decision folders

Scenario: Two writers on one repository
  Given desktop Playout and the phone app open on the same throwaway repository
  When each saves a change
  Then the other shows it, and a write based on an older version is refused

Scenario: Test without touching real work
  Given stand-in agents and throwaway repositories
  When the work is verified
  Then the existing tests pass with the same or higher counts
  And no real project, paid agent run or the demo on port 4747 is used or restarted without Lane's say

Scenario: Pass the panel and Lane's review
  Given the implementing orchestrator presents the finished work and its evidence to three judges: GPT-6.2 sol at high effort, Opus at medium effort and Opus at high effort
  When each judge reviews whether it is easy to use, matches Playout's design and animation, and is reliable for people and agents
  Then each of those three criteria receives at least two approvals
  And the full panel judges again after any change
  And Lane reviews it before it is marked done
```
