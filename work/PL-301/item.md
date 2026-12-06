# PL-301: A backlog link with a non-string folder is read differently by Decide and the server

Bug
Category: Minor bugs
Parent: PL-166
Serves: Better tools
Changes: flow backlog links

## Current behavior

Found by the PL-166 review (2026-12-05). A link whose `repo` is not a string is skipped by Decide but resolved to the primary folder by the server, so Decide says "answered there" without having read the file.

## Desired behavior

Both read such a link the same way: it is a broken link with a problem line.

## Definition of done

```gherkin
Scenario: A link with repo 7
  Given a decision links a D-NN with repo set to the number 7
  When I open Decide
  Then the decision shows a problem line
  And it is not counted as answered
```
