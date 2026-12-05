# PL-211: Undo after a change and a Make it work rebuild drops the rebuild; big prototypes may not fit one reply

Bug

## Current behavior

Since PL-186 (review 2026-12-05): after an Ask change and then a Make it work rebuild, Undo brings back the prototype from before the change and silently drops the rebuild, because Make it work does not clear `previous/`. A change sends the whole prototype to the agent and needs it back whole, which can exceed the agent's output limit on a large prototype. About 8 link-security tests call `symlinkSync` without `'junction'`, so they cannot run on Windows without Developer Mode; `test/http/discard-work-tree.test.js` hangs under load (seen on untouched main).

## Desired behavior

Make it work clears `previous/` (or Undo is offered only for the latest step); large prototypes are changed in parts; link tests use junctions on Windows; the work-tree test finishes under load.

## Definition of done

```gherkin
Scenario: Undo after a rebuild
  Given a concept was changed from Ask and then rebuilt with Make it work
  When I look for Undo
  Then Undo is not offered for the change
  And the rebuilt prototype stays
```
