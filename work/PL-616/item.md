# PL-616: In the Owner seat, "Choose this" on a thread leaves a double backing when the settle is refused, and stays pressable while it is sent

Bug
Category: Minor bugs
Parent: PL-612
Serves: Better tools
Changes: Decide/comment thread

## Current behavior

Found by the review of PR #11, the PL-612 Owner seat (2026-12-10). "Choose this" on a comment thread in the Owner seat sends a backing and then a settle. If the settle is refused (a version that is ruled out, say), the Owner's backing for both seats stays on the comment. The button also stays enabled between the two requests, so a second press sends them again.

## Desired behavior

A refused settle leaves the comment as it was before the press, or says plainly that the backing stays. The button is disabled while the choice is being sent.

## Definition of done

```gherkin
Scenario: Refused settle
  Given the Owner presses Choose this on a version that cannot be applied
  When the settle is refused
  Then the thread shows why, and the backing is as it was before the press, or the thread says it stays

Scenario: Double press
  When the Owner presses Choose this twice quickly
  Then only one choice is sent
```
