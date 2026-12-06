# PL-168: A record-authority question file can quietly stay Open

Bug
Category: Serious bugs
Parent: PL-107
Serves: Better tools
Changes: Decide/linked questions

## Current behavior

Since PL-107 Playout updates a D-NN file linked with authority record when the feature's choice changes, but when the file can't be written or can't hold the answer (no letter for the option, own words without a Custom answers line) it stays Open with no note in Decide; a crashed save replayed on startup doesn't rewrite it until the next save; the BACKLOG.md Status cell is left as is, so an item stays at Needs decision after Playout answers its last question; letters in a generated file follow the record's option order, so removing or reordering an option shifts them. Found by the PL-107 run and review, 2026-12-05.

## Desired behavior

Decide says when a linked question file could not be updated and why, and the item's status can be moved on from there.

## Definition of done

```gherkin
Scenario: Answer the file can't hold
  Given a feature decision linked with authority record to a D-NN file without a Custom answers line
  When the person answers in their own words
  Then Decide says the question file stays Open and why
```
