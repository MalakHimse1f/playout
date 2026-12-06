# PL-230: Research lists one competitor under two names and finds no complaints for the alias

Bug
Category: Moderate bugs
Parent: PL-208
Serves: Better tools
Changes: flow concept research

## Current behavior

Since PL-208 (real run, 2026-12-05): the finance brief's research named "Quicken Simplifi" and "Simplifi", and "Copilot" and "Copilot Money", as separate competitors. The App Store and community workers found complaints under one name, so research.md shows sourced complaints for one and "Could not find first-hand complaints" for the other. Small apps (Future Cash, Cashflows) also ended with no complaints at all, with no line saying how many reviews the store had.

## Desired behavior

Each competitor appears once in research.md, under its App Store name, with its complaints. A competitor with no complaints says why (no App Store listing, too few reviews, no posts found).

## Definition of done

```gherkin
Scenario: One name per competitor
  Given the competitors worker names "Simplifi" and the reviews worker finds "Quicken Simplifi"
  When research.md is written
  Then it has one "### Quicken Simplifi" section with the complaints
  And no "Could not find" line for "Simplifi"
```
