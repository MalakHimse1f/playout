# PL-397: Make a demo writes the prototype directly and may mix with a concept change

Bug
Category: Moderate bugs
Parent: PL-209
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-209 run and review (2026-12-06). Make a demo writes `app/index.html` directly rather than through the swap that PL-209 made the one way to change a concept, so a demo and a change on the same concept may race and mix (not yet verified).

Checked by the PL-397 run (2026-12-06): since PL-211, Make a demo writes through the same swap (`.next/` and `swap.json`), and a change, Make a demo and the autopilot are jobs, of which one runs per feature, while Undo is refused when one runs. So the steps never overlapped, but the refusal named the running job by its id and kind ("Job 26fa42136284 (change) is already running here"), and Make a demo was greyed out during a change with no reason given.

## Desired behavior

Make a demo goes through the same swap and refuses while a change is in progress, or the other way round.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the second step is refused, not queued. The one-job-per-feature rule at the job start already keeps a change, its Undo and Make a demo apart on a concept, and a queued agent run would spend later on screens the first step may have replaced.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): every refusal at the job start says what is running in the activity panel's words and what to do, for every kind of job: "Playout is still changing concept 1. Wait for it to finish, or stop it, then try again." Undo's ends "then undo". The running job's id and kind go beside the words in the reply, for a page to follow it, never in them.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): while a step runs on the feature, Make a demo (and Rebuild) is held rather than disabled: it looks unavailable, and pressing it shows that refusal instead of doing nothing.

## Definition of done

```gherkin
Scenario: Demo during a change
  Given a concept change is running
  When the owner presses Make a demo on the same concept
  Then one waits for or refuses the other and the concept is wholly one version
```
