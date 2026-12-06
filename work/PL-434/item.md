# PL-434: A heading Playout accepts can still fail the repository's own heading check

Bug
Category: Moderate bugs
Parent: PL-206
Serves: Better tools
Changes: flow concept backlog

## Current behavior

Found by the PL-206 run and review (2026-12-06). Playout checks forbidden heading words with Unicode letter rules, but `work/check.mjs` uses `\b`, so a title like "Planéte" passes Playout and then fails check.mjs.

## Desired behavior

Playout and check.mjs match heading words the same way.

## Definition of done

```gherkin
Scenario: Accented word
  Given the backlog forbids headings with the word Plan
  When Playout writes an item titled Planéte release
  Then check.mjs passes on the written item, or Playout refused it first
```
