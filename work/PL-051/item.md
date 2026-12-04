# PL-051: Serve every registered project's backlog with safe answers

Enhancement

## Desired behavior

Depends on: PL-050 done and PL-048 done (own answers and notes in Decide). Runs in parallel with PL-052, PL-053 and PL-054: PL-051 and PL-054 each work from the repository contract agreed in PL-049 and saved by PL-050, and neither waits on the other's code. PL-055 integrates their interfaces.

The phone app (the Playout Remote fork in `/Users/lane/Documents/playout-remote`) and agents get one documented way to read and answer every registered project's backlog: all projects, their items, each item's spec, decisions and wireframes, lifecycle status, and live changes. The fork's `docs/REMOTE.md` on branch `t3/pr-data-layer` is a starting point; PL-049's contract wins where they differ. A request from another device needs the access key, and every write checks it.

```gherkin
Scenario: Every project's backlog
  Given several registered projects, some in Playout's format and some in ShapeShiftr2's
  When the app asks for projects and then one project's items
  Then each project shows its counts, and its items come in the file's priority order with ID, title, type, status, Area when there is one, and a one-line summary

Scenario: One item in full
  Given an item with a spec, decisions and a wireframe
  When the app asks for it
  Then it gets the description, the user experience, the definition of done, each decision with its options, recommendation and answer, and the item's wireframe, current screenshots and images, served so no script in them runs

Scenario: First valid answer wins
  Given two people have the same open decision
  When both answer it
  Then the first valid answer is saved to the decision file
  And the second is refused with the saved answer shown and its own text returned unchanged

Scenario: Answer with own words or a note
  Given an open decision
  When the person answers in their own words, or picks an option and adds a note
  Then the decision file records the answer, the date and the note by the contract
  And when it was the item's last open decision, the item's status moves as the contract says

Scenario: Stale answer
  Given the decision file changed after the app read it
  When the app sends an answer based on the older version
  Then nothing is written and the newer decision is returned

Scenario: Live changes
  Given the app is open on a project
  When desktop Playout, an agent or an editor changes the backlog or an item's files
  Then the app hears which items changed within two seconds
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Bad files and bad input
  Given a throwaway backlog with a missing file, a malformed row and a malformed decision
  When its items are read and answers are sent with empty, whitespace-only and overlong text
  Then the broken item comes with a warning and the rest load
  And invalid answers are refused with a clear reason and nothing is written

Scenario: Without the key
  Given a request from another device without the access key or with a wrong one
  When it reads or writes
  Then it is refused and nothing is written

Scenario: Documented for agents
  Given only the contract and this interface's documentation
  When an agent lists, reads and answers an item in a throwaway repository
  Then it succeeds without other help

Scenario: Test without touching real work
  Given stand-in agents and throwaway repositories in both formats
  When the work is verified
  Then the tests pass
  And no real project, paid agent run or the demo on port 4747 is used or restarted without Lane's say

Scenario: Pass the panel and Lane's review
  Given the implementing orchestrator presents the finished work and its evidence to three judges: GPT-6.2 sol at high effort, Opus at medium effort and Opus at high effort
  When each judge reviews whether it is easy to use, matches Playout's design and animation, and is reliable for people and agents
  Then each of those three criteria receives at least two approvals
  And the full panel judges again after any change
  And Lane reviews it before it is marked done
```
