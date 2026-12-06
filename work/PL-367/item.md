# PL-367: The out-of-date orders note gives wrong advice for dropped orders and to visitors

Bug
Category: UI/UX
Parent: PL-169
Serves: Better tools
Changes: Spec/Files

## Current behavior

Found by the PL-169 run and review (2026-12-06). A dropped order whose file couldn't be removed is said to be "not written again", and the note points to copying it from the Backlog, where it no longer exists. The Spec note also says "Export again once that is fixed" to visitors, who can't export.

## Desired behavior

A dropped order's leftover file is described as no longer part of the plan and to be deleted, and visitors see the note without owner-only advice.

## Definition of done

```gherkin
Scenario: Dropped order whose file is locked
  Given an order was dropped from the plan and its file couldn't be removed
  When I open the Spec's Files
  Then the note says the file is no longer part of the plan and does not point to the Backlog
```
