# PL-384: Close-title matching treats weekly and week as different words

Bug
Category: Minor bugs
Parent: PL-172
Serves: Better tools
Changes: Decide/question link chooser

## Current behavior

Found by the PL-172 run and review (2026-12-06). `similarQuestion` in `src/core/backlog.js` only strips a plural "s" when comparing words, so "Weekly" and "week" don't count as the same word and some close titles are not suggested.

## Desired behavior

Common word endings (s, es, ly, ing, ed) are ignored when comparing titles.

## Definition of done

```gherkin
Scenario: Weekly and week
  Given a decision Weekly summary email and an Open question Week summary email
  When I open the link chooser
  Then the question is suggested as a similar title
```
