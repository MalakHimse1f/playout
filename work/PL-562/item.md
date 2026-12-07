# PL-562: ci.yml reads contents only and cancels a superseded run

Enhancement
Category: Enhancements
Serves: Better tools
Changes: flow CI

## Desired behavior

Found by the review of PR #1 (2026-12-07). `.github/workflows/ci.yml` sets no `permissions`, so its jobs get the repository's default token rights, and a new push to a pull request leaves the older run going. The workflow sets `permissions: contents: read` and a `concurrency` group per workflow and ref with `cancel-in-progress: true`.

```gherkin
Scenario: Two pushes in quick succession
  Given a pull request
  When a second commit is pushed while the first run is still going
  Then only the run for the newer commit finishes
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: The CI token can only read
  Given the CI workflow
  When a job runs
  Then its token has contents read and nothing more

Scenario: A newer push cancels the older run
  Given a CI run in progress for a pull request
  When a new commit is pushed to that pull request
  Then the older run is cancelled
  And the new run continues
```
