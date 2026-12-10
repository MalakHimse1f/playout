# PL-613: In the Owner seat, comment threads still say a comment closes once both seats back it

Bug
Category: UI/UX
Parent: PL-612
Serves: Better tools
Changes: Decide/comment thread

## Current behavior

Found by the review of PR #11, the PL-612 Owner seat (2026-12-10). On a comment thread in the Owner seat, the keep row still reads "The comment closes once both seats back this." The Owner settles a comment in one press, so that text is wrong. In the product seat, a decision the Owner settled reads only as a generic lock ("cannot change directly: the owner settled it"). It does not say who settled it, or that the Owner can change it.

## Desired behavior

In the Owner seat, the thread says that choosing an outcome settles it. In other seats, a decision the Owner settled names the Owner who settled it and says how to change it.

## Definition of done

```gherkin
Scenario: Owner reads a thread
  Given the person running Playout sits in the Owner seat
  When they open an open comment on a decision
  Then no line says the comment waits for both seats

Scenario: Product reads an Owner-settled decision
  Given the Owner settled a decision by choosing
  When someone in the product seat opens it
  Then the step names who settled it and how it can change
```
