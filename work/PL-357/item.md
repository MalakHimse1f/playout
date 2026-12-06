# PL-357: Taking an answer back or a new Open question file leaves the backlog failing its check

Bug
Category: Moderate bugs
Parent: PL-168
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-168 run and review (2026-12-06). Since PL-168 Playout moves an item off Needs decision when its last linked question is answered, but never back. Taking an answer back reopens the question file while the item stays at its waiting status, and Playout creating a new Open view for a Queued item (from PL-107) does the same. Both leave the backlog failing `check.mjs` (an open question while the status isn't Needs decision).

## Desired behavior

When Playout reopens or creates an Open question file for an item, the item's status goes to Needs decision, so the backlog stays valid.

## Definition of done

```gherkin
Scenario: Take an answer back
  Given Playout answered an item's last question and moved it to Queued
  When the person takes the answer back
  Then the item's status is Needs decision and check.mjs passes
```
