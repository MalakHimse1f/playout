# PL-288: A hand-edited .playout/.gitignore that drops settled reports gets no warning

Bug
Category: Moderate bugs
Parent: PL-143
Serves: Better tools
Changes: Project page/tracking note

## Current behavior

Found by the PL-143 run and review (2026-12-05). Since PL-143 only a .playout/.gitignore that matches an earlier Playout text exactly is offered the update. A file a person edited that still ignores `reports/settled/` and `updates/taken/` gets no note, so answered reports and taken updates keep leaving Git silently.

## Desired behavior

Playout still never changes a person's rules, but it tells the owner which lines leave those folders out of Git and what to add, and offers to add only the missing lines on consent.

## Definition of done

```gherkin
Scenario: Hand-edited file that ignores settled reports
  Given a person added a line to an older Playout .gitignore
  And it still ignores reports/settled/
  When the owner opens the project page
  Then a note names the lines to add
  And the file is not changed unless the owner accepts
```
