# PL-435: Make a backlog reads heading rules from the primary folder even when writing to another

Bug
Category: Moderate bugs
Parent: PL-206
Serves: Better tools
Changes: flow concept backlog

## Current behavior

Found by the PL-206 run and review (2026-12-06). Make a backlog reads the heading rules from the primary backlog, but Write backlog can target another folder with `repo`. A rule only that folder declares surfaces as a 409 at write time instead of going back to the agent.

## Desired behavior

The proposal is checked against the rules of the folder it will be written to.

## Definition of done

```gherkin
Scenario: Second folder forbids a word
  Given only the server folder's backlog forbids the word Steps
  When a concept backlog for the server folder is proposed
  Then a title with Steps goes back to the agent before writing
```
