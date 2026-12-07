# PL-565: The no-op write test compares file times to the exact millisecond and fails on Linux CI

Bug
Category: Minor bugs
Serves: Better tools
Changes: flow repository writes

## Current behavior

Found by the CI run on PR #2 (2026-12-07). `test/server/repository.test.js` "a write based on an older revision is refused and the newer file kept; identical bytes write nothing" sets the file time with `fs.utimesSync` and then checks `mtimeMs` with `assert.equal` (~436). On the ubuntu-latest runner the time read back was 1796678418654.999 for a set time of 1796678418655, so the test failed although the write changed nothing. The failure comes from floating-point rounding of the stored time, not from a write.

## Desired behavior

The test checks that the no-op write left the time unchanged within a millisecond, so rounding of the stored time does not fail it on any platform.

## Definition of done

```gherkin
Scenario: Stored time rounds below the set millisecond
  Given a file whose time reads back a fraction of a millisecond off the time that was set
  When the no-op write test runs
  Then it passes

Scenario: A write that does change the time
  Given a no-op write that touches the file
  When the test runs
  Then it fails and says the time changed
```
