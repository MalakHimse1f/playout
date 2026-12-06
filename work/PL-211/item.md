# PL-211: Undo after a change and a Make it work rebuild drops the rebuild; big prototypes may not fit one reply

Bug
Category: Serious bugs
Parent: PL-186
Serves: Better tools
Changes: flow concept change undo

## Current behavior

Since PL-186 (review 2026-12-05): after an Ask change and then a Make it work rebuild, Undo brings back the prototype from before the change and silently drops the rebuild, because Make it work does not clear `previous/`. A change sends the whole prototype to the agent and needs it back whole, which can exceed the agent's output limit on a large prototype. PL-208 confirmed it on a real run: a 12-screen prototype in one reply spent 4 x 64,000 output tokens on Opus high and failed, so Make it work became Make a demo (Lane): the agent writes only the taps and Playout builds the page from the drawn screens. A change still asks for the whole built page back in one reply; it should rebuild the demo from the changed screens and ask only for the taps. About 8 link-security tests call `symlinkSync` without `'junction'`, so they cannot run on Windows without Developer Mode; `test/http/discard-work-tree.test.js` hangs under load (seen on untouched main).

## Desired behavior

Make it work clears `previous/` (or Undo is offered only for the latest step); large prototypes are changed in parts; link tests use junctions on Windows; the work-tree test finishes under load.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): Make a demo clears `previous/` through the same swap a change and Undo use (the swap now lives in `src/server/concept-swap.js`; Make a demo is its third kind). It is the smaller correct choice: Undo already reads one folder to offer itself, so no second record of "the latest step" is needed, and a demo rebuilt from changed screens can never be swapped back under them. A rebuild that fails, or is killed partway, keeps the old demo and the change's Undo.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a change to a concept with a demo is two agent runs in one job: the drawing run changes the screens and spec (never sent the built page, never asked for it), then Playout rebuilds the demo from the changed screens with Make a demo's prompt, the agent replying with the taps only. Both must pass their checks before anything is written, and screens, spec and demo land in one swap. The `change` reply shape and app.md's change section are gone.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the work-tree test's hang could not be reproduced on Windows (14 copies at once, and alongside the server and HTTP suites, all finished). The one wait in it that depends on machine speed was `finished()`: it gave up after 500 polls 10 ms apart (about 5 s on a Mac, 10 s on Windows), less than one of its builds (some 95 git processes) takes on a loaded machine, and left the build running past its test. It now waits by time, to the suite's hang bound (HANG_MS), and backs its polls off instead of asking the same process every 10 ms.

## Definition of done

```gherkin
Scenario: Undo after a rebuild
  Given a concept was changed from Ask and then rebuilt with Make it work
  When I look for Undo
  Then Undo is not offered for the change
  And the rebuilt prototype stays
```
