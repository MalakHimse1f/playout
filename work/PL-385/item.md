# PL-385: A question file can stay marked as Playout's view after its link is gone

Bug
Category: Serious bugs
Parent: PL-172
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-172 run and review (2026-12-06). A redraft that drops a decision with a record link, or `sweep` removing a capability, leaves its D-NN file marked `Authority: record` with nothing linking it, so nobody can write it and the phone can't answer it. Unlinking a view whose folder label the project no longer has does the same. Since PL-172 a real item question can be such a view, so this matters more.

## Desired behavior

Every path that drops a record link gives the file back to its item (Open, Authority line removed), as an unlink does.

## Definition of done

```gherkin
Scenario: Redraft drops a linked decision
  Given a decision is linked with authority record to D-01
  When a redraft of the decisions drops that decision
  Then D-01 is Open again and no longer marked as Playout's view
```
