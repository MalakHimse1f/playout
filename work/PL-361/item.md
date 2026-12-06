# PL-361: A question file Playout can't create at all shows no note

Bug
Category: Minor bugs
Parent: PL-168
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Found by the PL-168 run and review (2026-12-06). If Playout can't create a linked question file at all (for example its folder can't be written), the failure is recorded but nothing shows it, because there is no file card to show it on.

## Desired behavior

Decide shows the failure on the feature's decision even when no file exists.

## Definition of done

```gherkin
Scenario: Folder can't be written
  Given the backlog folder can't be written
  When the person answers a decision that should create D-02
  Then Decide says D-02 could not be created and why
```
