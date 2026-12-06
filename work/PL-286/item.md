# PL-286: Report matching compares every printed line with every kept line

Bug
Category: Minor bugs
Parent: PL-138
Serves: Better tools
Changes: flow report matching

## Current behavior

Found by the PL-138 review (2026-12-05). `readLines` in `src/core/reports.js` compares every printed line with every kept line, which is slow on very large orders. It is cached per record, so it is rarely felt.

## Desired behavior

Matching compares pre-computed normalized text, so its time grows with the order's size, not its square.

## Definition of done

```gherkin
Scenario: A very large order
  Given an order with 5,000 lines
  When its reports are matched
  Then matching finishes in under a second
```
