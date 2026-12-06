# PL-132: Slice 1's playbook slot answers fill slice 2

Bug
Category: Serious bugs
Parent: PL-081
Serves: Better tools
Changes: flow next round

## Current behavior

Playbook slot answers for the whole slice are stored under the scope id `slice-1`, so after Start next round slice 1's answers fill slice 2. Found by the PL-081 run and review, 2026-12-05.

## Desired behavior

Each slice keeps its own slot answers; slice 1's stay on the record as history.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a slot answer keeps the slice it was given in (`slice`), as a request to skip a step does since PL-131. One kept before this change counts for the slice that was open when it was given; when that cannot be told (a round kept no start time), for none. This covers scenario slots too, since slice 2 keeps slice 1's scenarios under the same ids. Every reader and writer, server and web, goes through the helpers in src/core/record.js (`slotAnswers` for the current slice's answers, `withSlotAnswer` to set one, `pastSlotAnswers` for history). Earlier slices' answers are never deleted.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the slice-level scope id stays "slice-1" (the slice being built), and slice 1 still stores an answer under `slot::scope`, so existing records and tools read as before; a later slice stores its answer under `slot::scope::n`. Nothing carries over: slice 2 starts with every slot unanswered, even when slice 1's answer would still fit, so nobody hands off a detail written for the slice before. Prefilling from slice 1 can be added later as a separate choice.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the Required details drawer shows one quiet line above the slots once an earlier slice answered any ("Slice 1’s answers stay with slice 1. Slice 2 answers its own details."; from slice 3 on, "Earlier slices’ answers stay with them."), so it is clear why the slots are empty. It does not list the old answers and does not grow each round.

## Definition of done

```gherkin
Scenario: Slot answers in round 2
  Given slice 1 answered its playbook slots
  When the user starts the next round
  Then slice 2's slots start unanswered
```
