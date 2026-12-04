# PL-049: Agree one repository format shared with ShapeShiftr2

Enhancement

## Desired behavior

Depends on: nothing. Starts after PL-048 and any other Playout work in progress have finished. This is the first piece of the phone app: PL-050 waits on it, PL-051 to PL-054 and PL-056 wait on PL-050, and PL-055 brings everything together.

Write one contract for how a repository holds its backlog and its Playout project, and get Lane's agreement on it before any code changes. Desktop Playout, the phone app (the Playout Remote fork in `/Users/lane/Documents/playout-remote`) and agents will all read and write the same files by it.

The contract covers:

- The backlog as ShapeShiftr2 keeps it (`/Users/lane/Documents/ShapeShiftr2/BACKLOG.md`, read only as reference): a "How this works" list and one table in priority order, and per item `work/<ID>/` with `item.md`, `wireframe.html`, `current.html` and its images, and `decisions/D-NN.md`.
- Decisions: the question, lettered options, a recommendation, and the answer (`Choice:` a letter or the person's own words, `Decided:` a date, optional `Note:`), including an option chosen with a note.
- Lifecycle statuses and when each is set: ShapeShiftr2 uses Queued, In progress, Needs decision, Done, Installed and Deployed; Playout uses Open, In progress and Needs decision.
- The smallest compatible resolution of where the two backlogs differ: the Area column (Playout has one, ShapeShiftr2 does not), status names, retention (Playout deletes a passed item, ShapeShiftr2 keeps finished rows until Lane archives them), ID prefixes, and decision folders (Playout's checker rejects them today). A starting point for Lane to accept or change: each `BACKLOG.md` declares its own columns, statuses and retention in its "How this works" list, Area is optional, and readers never hardcode them.
- Playout's own project data: features, research, layouts by device and pose, specs and work orders, run and cost summaries, and project settings. Each file is marked canonical (kept in the repository and restored by a fresh checkout), generated (rebuilt from canonical files) or local-only (logs, caches, keys, tokens and machine paths, never committed).
- How a Playout feature links to a backlog item so its decisions live in one record, not two.
- How concurrent writers (desktop Playout, the phone app, agents and editors) notice a changed file: a write based on an older version is refused, the first valid answer to a decision wins, and nothing is overwritten silently.
- How existing projects move to the format without loss.

Earlier drafts to reuse where they fit: the fork's briefs `work/PR-001` to `work/PR-007` and `docs/REMOTE.md` on its branch `t3/pr-data-layer`. This contract replaces them where they differ.

```gherkin
Scenario: One contract both apps follow
  Given the agreed contract and a repository
  When an agent with nothing else reads or writes a backlog item, a decision or a Playout feature
  Then the files it writes are accepted by Playout, the phone app and both repositories' checkers

Scenario: Every Playout file has a home
  Given the files Playout writes today
  When a reader looks each one up in the contract
  Then it is marked canonical, generated or local-only, with where it lives

Scenario: Lane agrees before code changes
  Given the written draft
  When Lane reviews it
  Then each open question is shown with options and a recommendation
  And the version Lane agrees is committed before PL-050 starts
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Existing backlogs fit
  Given Playout's and ShapeShiftr2's backlogs as they are on main
  When they are checked against the contract
  Then both are valid, or each difference is listed with the smallest change that makes it valid
  And no file in ShapeShiftr2 is changed without Lane's say

Scenario: Worked examples
  Given the contract
  When a person or agent reads it
  Then it shows one item of each type, a decision Open and Decided with a letter, with own words and with a note, and a Playout feature with its layouts, spec and run summary

Scenario: Nothing secret is committed
  Given a throwaway project committed by the contract
  When the commit is inspected
  Then it holds no logs, caches, keys, tokens or machine-specific paths

Scenario: Pass the panel and Lane's review
  Given the implementing orchestrator presents the contract and its evidence to three judges: GPT-6.2 sol at high effort, Opus at medium effort and Opus at high effort
  When each judge reviews whether it is easy to use, matches Playout's design and writing, and is reliable for people and agents
  Then each of those three criteria receives at least two approvals
  And the full panel judges again after any change
  And Lane reviews it before it is marked done
```
