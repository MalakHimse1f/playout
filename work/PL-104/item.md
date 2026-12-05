# PL-104: Record conflict messages use code wording

Bug

## Current behavior

A record conflict shows technical wording such as "is not { option, ... }" to a person in the app. Found by the PL-059 run and review, 2026-12-05.

## Desired behavior

Record conflicts name the problem in plain words (which decision and what is wrong).

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): only a malformed decision answer (`choices` or `own` entry) is reworded. It names the decision by its title, or by its id when the record does not list it. Whole-field problems such as `"stage" is not a map by id` keep their wording and are filed as a separate item.

## Definition of done

```gherkin
Scenario: Plain record conflict
  Given a record with a malformed decision entry
  When the person opens the feature
  Then the conflict names the decision and the problem in plain words
```
