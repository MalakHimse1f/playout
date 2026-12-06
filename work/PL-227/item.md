# PL-227: Team build policy: trunk or branches, tests first, cloud workers and a headless CI check

Enhancement
Category: New features
Serves: Better tools
Changes: Settings/Playbook build policy

## Desired behavior

Lane, 2026-12-05: "FLEXIBLE enough to support the various types of ways that engineers and agents work"

The audit (docs/research/engineer-ready-audit.md) ranks a build policy that follows the team's integration model as the fourth flexibility gap. Trunk-based work and TDD are only Partial. The market study (docs/research/market-production.md) ranks a headless CLI for CI second by value against effort.

The Playbook gets a build policy with three choices:

- Where an item is built: a Playout feature branch and worktree (today's default), a short-lived branch per order merged to trunk, or an outside cloud worker. The cloud worker choice adds repo URL, revision, setup command and result fields to the handoff.
- Tests first: off, or on. When on, a build must record a failing test before the behavior change and a passing rerun after it.
- Merge gate: which checks must pass before a merge.

The CLI gets a stable machine contract. `run`, `export` and `review` with `--json` print a documented shape with a schema version. Exit codes are fixed: 0 passed, 1 a check failed, 2 waiting for a human approval, 3 bad input or setup. A new `playout verify <project> <handoff>` checks a pinned handoff offline: the revision matches, the files are present, and the scenarios and checks still pass. The docs gain one example CI workflow. `--auto` stand-in approvals stay limited to demo and evaluation runs.

```gherkin
Scenario: CI waits for approval
  Given a handoff is pinned at revision ab0f02e4 and engineering has not accepted it
  When CI runs playout verify with --json
  Then it exits with code 2 and the JSON says it is waiting for approval
```

## Desired user experience and UI

Settings, Playbook gets a "How we build" card with three rows: Where (three choices), Tests first (toggle with one line of explanation) and Merge gate (check list). The cloud worker choice shows the setup command field. Work orders show the policy in one line, such as "Short-lived branch to main. Tests first." A build that skipped the failing test shows "No failing test recorded" in its result. See wireframe.html.

## Definition of done

```gherkin
Scenario: Verify passes on a clean handoff
  Given an accepted handoff whose files and checks all pass
  When I run playout verify with --json
  Then it exits with code 0 and prints the schema version

Scenario: Verify catches a drifted handoff
  Given a file listed in the handoff was changed after it was pinned
  When I run playout verify
  Then it exits with code 1 and names the file

Scenario: Tests first is enforced
  Given the team turned Tests first on
  And a build changed behavior with no failing test recorded first
  When the build finishes
  Then its result says "No failing test recorded" and it is not marked done

Scenario: Trunk mode
  Given the policy is a short-lived branch per order merged to trunk
  When an order is built
  Then its branch is made from trunk and named for that order

Scenario: Cloud worker handoff
  Given the policy is an outside cloud worker with setup "npm ci"
  When I copy an order
  Then the copy names the repo, revision, setup command and the result fields to return
```
