# PL-300: Reading a record with backlog links reads every feature's record

Bug
Category: Minor bugs
Parent: PL-166
Serves: Better tools
Changes: flow backlog links

## Current behavior

Found by the PL-166 review (2026-12-05). Since PL-166 each read of a record with backlog links reads every feature's record.json to build the project-wide link list, so a project page with N such features does about N squared reads.

## Desired behavior

The project-wide link list is built once per request, or cached by file modification time.

## Definition of done

```gherkin
Scenario: Twenty linked features
  Given 20 features each link a D-NN
  When I open the project page
  Then each record.json is read at most twice
```
