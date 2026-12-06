# PL-172: Decisions added later can't be linked to backlog questions

Bug
Category: Serious bugs
Parent: PL-109
Serves: Better tools
Changes: Decide/question link chooser

## Current behavior

Since PL-109 drafted decisions can be linked to a D-NN question automatically or by hand, but decisions added later through capabilities can't be linked because `decisionLinks` doesn't read them. Unlinking a decision whose file Playout answers (authority record) leaves that file marked as Playout's read-only view with no link to it. A close but not identical title is never linked automatically, so some real duplicates are missed. The link chooser's keyboard focus and arrow keys were checked only by a source test, not in a browser. Found by the PL-109 run and review, 2026-12-05.

## Desired behavior

Every feature decision can be linked, an unlinked record-authority file stops claiming to be Playout's view, and the chooser's keyboard use is tested in a browser.

## Definition of done

```gherkin
Scenario: Link a capability decision
  Given a decision added through a capability
  When the person links it to an Open D-NN question
  Then the decision is linked to that file
```
