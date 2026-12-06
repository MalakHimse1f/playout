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

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): A concept's autopilot assumptions start as defaults owned by the person proposing, since autopilot answered them on that person's behalf; a feature's assumption that changes the build and that no owner decided, and a stage's open question, start as Needs a decision; one an owner accepted or answered on the Spec keeps that owner; the rest stand as defaults for engineering to confirm. The project-wide footing (conventions, settled lines and drawn components that change nothing, the stack, what the platform supports, what is fixed) is left off items: on the habit tracker it was 19 of 20 lines, and the real run's first item went from 9 lines to 5.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): A feature item's size is the sum of the work orders it holds when the team sizes in its own unit (days, points) and the plan covers its scenarios (a foundation order counts in the first item that needs it), else its scenarios' share of Scope's size for their slice; in agent time it is always that share, since Scope's estimate is the calibrated one and the real run's plan put 270 minutes on a slice Scope sized at 37; a concept item's is the agent's number in the team's unit, sent back when it is in another unit, or the sizing model's estimate when the team counts agent time. The source line says which. Scope's own total and the plan's total still differ when the plan adds foundation orders; that stays PL-533's.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): With a plan, a feature item waits on another only where one of its work orders waits on one of the other's; the agent's waits are kept only when there is no plan. A concept's waits stay the agent's, with a sharper rule in its guidance.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): Every write copies the spec (and a concept's screens) into the backlog folder's `docs/<name>/`, also when the spec already lives in that folder, and the item links to that copy, which is never overwritten. Writing a concept's proposal is refused once its spec has changed since, as a feature's already was.

```gherkin
Scenario: An autopilot assumption reaches the item
  Given run.json assumed "show today and six prior local calendar days"
  When I make a backlog for the concept
  Then the "Open Streak" item lists that assumption with its owner and disposition
```

## Desired user experience and UI

Each item card on the Backlog item list shows four short rows under the title: Assumptions (count, expand to read, each with Accept as default or Needs a decision), Not in this item, Size (for example "1 day" or "3 points"), and Waits on. A footer line shows "From spec revision 7f3a2c1" with the spec link. A card with a blocker is marked "Needs decision" and the write button says how many items will be held. See wireframe.html.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): Accept as default and Needs a decision on a card set the assumption for that proposal only, with the person's name, on every card that carries it; they do not write the feature's own assumption decisions, which would change the spec's revision under the proposal. The held count is said in the footer line beside Write ("1 will be held as Needs decision"), and the button keeps "Write 3 items". The spec link on a proposed card opens the spec while it is at the proposal's revision; on a written card it opens the copy in the backlog folder.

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
