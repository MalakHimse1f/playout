# PL-122: More tests wait on fixed sleeps for file watchers

Bug

## Current behavior

test/http/repository.test.js (3 places) and test/http/backlogs.test.js sleep 300ms for a file watcher to start, the same lost-first-change risk PL-074 fixed in live.test.js; live.test.js "an outside agent's update is taken in at once" and "a project added by the command line" still use fixed 150/400ms sleeps and under-5000ms checks; and the shared listen().until helper in test/http/helpers.test.js has a fixed 5s limit for every HTTP test. Found by the PL-074 run and review, 2026-12-05.

## Desired behavior

These tests first prove the watcher is live with an unrelated change, then make the change under test once, and use bounded condition waits instead of fixed sleeps.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a headless-Chrome run's time limit (25 s to measure, 60 s for a picture) grows with the machine's load, by the load over its cores (the busier of the last 1 and 5 minutes), from 1 to 4 times, and is worked out again while the browser runs; a browser that runs out of time is tried once more in a fresh profile, as under load a few browsers never finish while the next takes seconds. The Chrome tests lose their own fixed 60 s and 180 s limits, as each browser run is bounded by its own. Rejected: one browser at a time across processes through a lock in a temp dir; under load from other processes a lone Chrome still took over 25 s, and queueing cut the suite's share of the processor. The 2-second checks in the repository and backlogs tests stay: they held under load. The live update test checks it was told before the 15-second safety look first ran, in place of under 5 seconds.

## Definition of done

```gherkin
Scenario: Watcher tests under load
  Given the full suite runs on a heavily loaded machine
  When the repository, backlogs and live watcher tests run
  Then they pass without depending on fixed sleeps
```

Also: `test/http/component-kits.test.js` \"buttons and fields pass Measurable on iPhone Duo states while a real overflow still fails\" failed once in the full suite on the PL-079 merge (2026-12-05) and passed twice alone.

Also: `test/http/kits-by-kind.test.js` "headless Chrome measures speculative foldable device kit and surface kit" failed once in the full suite on the PL-087 merge (2026-12-05) and passed twice alone. Both overnight Chrome measurement flakes happen only under full-suite load.

Also (2026-12-05): the PL-085 runner's first full suite had 3 headless-Chrome timeouts (~25 s) in `kits-by-kind`, `camera-cutouts` and `feature-devices` while another full suite ran in parallel; all passed alone and on rerun.

Also (2026-12-05, PL-101 merge and PL-100 run): `component-kits` Measurable and `kits-by-kind` foldable tests failed together in one merge suite while the PL-100 runner ran its suite; `component-kits.test.js:252` timed out taking a headless-Chrome screenshot after 25 s in both of the PL-100 runner's full runs. All pass alone. The 25 s raster timeout should be bounded by load, not fixed.
