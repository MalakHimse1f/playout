# PL-104: Record conflict messages use code wording

Bug

## Current behavior

A record conflict shows technical wording such as "is not { option, ... }" to a person in the app. Found by the PL-059 run and review, 2026-12-05.

## Desired behavior

Record conflicts name the problem in plain words (which decision and what is wrong).

## Definition of done

```gherkin
Scenario: Plain record conflict
  Given a record with a malformed decision entry
  When the person opens the feature
  Then the conflict names the decision and the problem in plain words
```
