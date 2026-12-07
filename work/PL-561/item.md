# PL-561: CI runs the browser tests

Enhancement
Category: Enhancements
Serves: Better tools
Changes: flow CI

## Desired behavior

Found by the review of PR #1 (2026-12-07). The `test` job in `.github/workflows/ci.yml` runs `node --test` on ubuntu-latest, where `findBrowser()` finds no browser, so the 160 browser tests do not run in CI. The job sets `PLAYOUT_CHROME=/usr/bin/google-chrome`, or relies on PL-560 finding it, so they run on every pull request. Some may fail the first time they run on Linux; fix or file those.

```gherkin
Scenario: A browser test fails on Linux
  Given the CI test job with a browser
  When a browser test fails only on Linux
  Then the job fails and names the test
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Browser tests run on a pull request
  Given a pull request against main
  When the CI test job runs
  Then the browser tests run instead of being skipped
  And the job passes
```
