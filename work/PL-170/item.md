# PL-170: A single decisions run can redo Ground while facts wait for people

Bug
Category: Serious bugs
Parent: PL-116
Serves: Better tools
Changes: flow decisions run

## Current behavior

Since PL-116 single and range runs share `groundThenPrice`, but a single run of decisions (`src/server/http.js` ~721) doesn't check unconfirmed facts the way a range does (`waitingFor`, `src/server/pipeline.js` ~162), so a stale Ground can re-run (a paid call) where a range would wait. When an `--auto` range stops to wait, the step after the loop (~260) still runs Ground, pricing and the stand-in for the next stage (not reachable today). The Brief wire drawing (`src/web/js/steps/brief.js` ~146) counts only done cards as live, so a feature whose only finished card is a stale Ground replays the wire animation on every repaint, and the Brief tab keeps its done tick while Ground is out of date. Found by the PL-116 run and review, 2026-12-05.

## Desired behavior

No run redoes Ground or prices anything while people are waited on, and the Brief tab and wires agree with a stale Ground.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the wait for people lives in `groundThenPrice` (pipeline.js), which every single run, range and `--auto` run goes through before it runs Ground, prices or answers for the stand-in. A single run that waits ends like a range that waits: a finished job with `waiting` in its result, no agent call, and the "stopping before ..." line; Agent activity titles a run that ran nothing "Waiting for people".

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): while Ground is out of date the Brief tab shows "ready" (the grey mark, a run is next) instead of the done tick, and the Brief wires count any card that is not idle as drawn, so they animate in once and not on every repaint.

Decided 2026-12-06 by the PL-170 review for Lane (Lane may change it): Layout and the plan wait only for open decisions in this slice, as the app checks before it lets them run; an open decision moved to the next slice does not hold them. The grey mark of an out-of-date Ground is worded "out of date", not "ready", in the Brief tab's title and in the folded step picker's name.

## Definition of done

```gherkin
Scenario: Single decisions run waits for facts
  Given a feature with unconfirmed facts and an out-of-date Ground
  When a single decisions run starts
  Then no agent call is made
  And the run says it is waiting for people
```
