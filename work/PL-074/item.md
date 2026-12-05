# PL-074: Timing tests fail now and then under full-suite load

Bug

## Current behavior

`test/server/review.test.js` "fix rounds stop when the agent time reaches an allowance in agent time" sometimes fails during a full `node --test` run and passes on its own. It was seen in the PL-017 run on 2026-12-04, and an unnamed full-suite failure was seen once in the PL-013 run. `test/http/backlog-builds.test.js` "a confirmed Stop leaves no agent process" also failed once in the PL-025 full run and passed on rerun. In the PL-032 run, "closing the server stops a running build and leaves no agent process" (`test/http/backlog-builds.test.js`) and "reach every page of the project" (`test/http/live.test.js`) failed under load and passed on rerun. Overnight 2026-12-05 the review allowance test failed again in the PL-063 and PL-065 runs, and a Chrome test ("the New habit sheet keeps Save clear of the inner camera", `test/server/camera-cutouts.test.js`) was cancelled under load on the PL-071 merge and passed on rerun.

## Desired behavior

The test measures agent time without depending on wall-clock timing, so it passes on every full run.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a browser that is still running at its time limit is killed outright (SIGKILL) and the check reports "timed out", with no automatic second try. Before, it was only asked to stop, and a Chrome that stalled while stopping kept the check (and the camera test) waiting until the test runner cancelled it. A retry could be added in `run` in `src/server/raster.js` if stalls turn out to be common; it would need a fresh profile folder for the second try.

## Definition of done

```gherkin
Scenario: Full suite under load
  Given the full test suite runs with other work on the machine
  When the review allowance and backlog-builds Stop tests run
  Then they pass on every run, without depending on how long the machine takes
```
