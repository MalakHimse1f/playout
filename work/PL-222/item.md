# PL-222: Proposed backlog items carry assumptions, exclusions, size, dependencies and the approved revision

Enhancement
Category: Enhancements
Parent: PL-528
Serves: Better tools
Changes: Backlog/item list

## Desired behavior

Lane, 2026-12-05: "takes a PM from concept to Engineer ready. If it doesn't do that yet, we have to get it up to that standard"

The audit (docs/research/engineer-ready-audit.md) found that Make a backlog (`src/server/concept-backlog.js`) drops what autopilot decided. `run.json` listed four assumed answers, but no item carried them. Items had no exclusions, no estimate, no dependency and only a mutable spec path.

PL-528 gives every route (Feature, Improvement, Fix, Concept, Refactor UI/UX) one Backlog item list where items are proposed with five scope lines. This item makes those lines faithful for every route. Each proposed item now carries:

- The assumptions that affect it. For a concept they are read from autopilot's `run.json`; for a feature, from the record's assumptions (PL-219). Each has an owner and is either an accepted default or a blocker.
- Exclusions: the spec's out of scope list plus the item's own "not in this item" lines.
- A size in the team's unit from Settings, not a fixed one-day guess.
- The items it waits on, by ID. The first item must work on its own or name the item that enables it.
- The approved spec revision and a repo-relative, clickable spec link.

These go inside the item's existing sections, so the written folder still passes `work/check.mjs`. An item with a blocking assumption is written with status Needs decision and a `decisions/D-01.md` question. It is not queued as Open.

```gherkin
Scenario: An autopilot assumption reaches the item
  Given run.json assumed "show today and six prior local calendar days"
  When I make a backlog for the concept
  Then the "Open Streak" item lists that assumption with its owner and disposition
```

## Desired user experience and UI

Each item card on the Backlog item list shows four short rows under the title: Assumptions (count, expand to read, each with Accept as default or Needs a decision), Not in this item, Size (for example "1 day" or "3 points"), and Waits on. A footer line shows "From spec revision 7f3a2c1" with the spec link. A card with a blocker is marked "Needs decision" and the write button says how many items will be held. See wireframe.html.

## Definition of done

```gherkin
Scenario: Exclusions are inherited
  Given the concept says no accounts, sync or notifications
  When I open its Backlog item list
  Then each item lists those under Not in this item

Scenario: A feature's assumptions reach its items
  Given the feature "Daily streak" has an assumption accepted as the default
  When its Backlog step proposes items
  Then the item it affects lists that assumption with its owner and disposition

Scenario: Size uses the team unit
  Given the team sizes in points
  When the backlog is proposed
  Then each item shows a size in points

Scenario: Dependencies are named
  Given "Undo a check-in" needs "Check in" first
  When I write the backlog
  Then the "Undo a check-in" item names the check-in item it waits on

Scenario: Revision survives a later spec edit
  Given I wrote the backlog from spec revision 7f3a2c1
  And the spec was revised afterward
  When I open an item's spec link
  Then it opens the spec as it was at 7f3a2c1

Scenario: A blocker holds the item
  Given an assumption is marked Needs a decision
  When I write the backlog
  Then that item is written as Needs decision with a decisions/D-01.md question
  And node work/check.mjs passes
```
