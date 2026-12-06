# PL-528: Every route ends in scoped backlog items

Enhancement
Category: Enhancements
Blocks: PL-199, PL-222
Serves: Every route ends in backlog items
Changes: Backlog/item list

## Desired behavior

Lane, 2026-12-06: "It looks like routes really need to be enhanced. After the user has completed any of those paths, and has specs and wireframes, it needs to be decomposed into backlog items, scoped, etc."

Today (mac/main c06fdd8) only Concept writes real backlog items: Make a backlog on the concepts canvas (`src/server/concept-backlog.js`) writes BACKLOG.md rows and `work/<ID>/` folders after a confirm. Feature, Improvement and Fix reach the Backlog step but end in work orders and `out/backlog.json`, never in BACKLOG.md. Refactor UI/UX stops at its research board. A person sees up to three lists for one piece of work: the concept's confirm sheet, the Backlog step's work orders, and the project page's backlog list.

Once any route (Feature, Improvement, Fix, Concept, Refactor UI/UX) has its spec and wireframes, one shared step decomposes it into backlog items: the feature's Backlog step. It is the only place items are proposed, edited and written, for every route.

- What each route brings. A Feature, or an Improvement or Fix on the full path, brings its accepted spec, its slices from Scope, its Layout wireframes and its work orders: the slice being built is split into items by the agent run a Concept's spec gets, and what waits for the next slice is one item. An Improvement or Fix on One scenario brings one item. A Concept brings its spec and screens, as Make a backlog reads them today; Make a backlog on the canvas opens this step instead of its own sheet. A Refactor UI/UX brings its spec and refactored wireframes once the person accepts it (PL-199, with the refactored version from PL-198).
- Each proposed item is an Enhancement with a title, the part of the spec it builds, the wireframes of its screens, its Gherkin scenarios, and its scope: size, the items it waits on, the assumptions that affect it, what is not in this item, and the spec revision it was proposed from.
- The proposal is shown to the person first. They can edit any item (title, scenarios, scope lines), drop an item, or confirm. Nothing is written before confirm.
- On confirm, the kept items are written once, with Concept's machinery (proposal kept beside its job, the written mark, the format check before any write, next free IDs): rows in BACKLOG.md and `work/<ID>/` folders with `item.md` and `wireframe.html`. In a backlog with a `Category` column, each row goes at its category's place, above finished rows, and each `item.md` carries the `Category:`, `Serves:` and `Changes:` lines, so the folder's own check passes. (Make a backlog today appends rows at the very end with no header lines.)
- Work orders are derived from the written items, never a second list. Each item's scenarios are its work orders, shown inside that item on the same list. Build, review and verdicts keep working per order, and `out/backlog.json` lists the items with their orders.
- A feature's record keeps the IDs of every item it wrote, with the spec revision. docs/REPOSITORY-FORMAT.md section 7, which today links one feature to at most one item, says so.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): PL-222 and PL-199 stay as their own items and become children of this one (`Parent: PL-528`), built after it. This item builds the shared step: the one list, the proposal from every route, edit, drop, confirm, the single write, the item shape with its five scope lines, and work orders derived from items. PL-222 then makes the scope lines faithful for every route (assumptions with owner and disposition from `run.json` or the record's assumptions, size in the team's unit, a revision that survives later edits, a blocker held as Needs decision with a `decisions/D-01.md`). PL-199 adds Accept refactor on the board and the links from each item back to its board section; its "the Backlog step does not change" line is replaced by this step. Three pieces, each buildable and judged alone, instead of one item too large to review.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): A Feature, Improvement or Fix (and an accepted refactor) is decomposed by the same agent run a Concept's Make a backlog uses, with the same slicing rule (about a day, at most six scenarios, split by what a person does), given the feature's spec, its scenarios with their ids, its Layout wireframes and its work orders. Each item names the spec scenarios it builds, never new ones, so its work orders stay grouped under it; what waits for the next slice is one more item that waits on them all. One scenario is one item with no run. When no agent is set up, or its run does not give a slicing that passes the checks (every scenario in exactly one item), the step proposes one item per slice and says so on the list. This replaces the earlier decision of one item per slice with no agent, which left a typical feature as one coarse item.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): The category follows the route: Feature and Concept go in New features, Improvement in Enhancements, Fix in Moderate bugs, Refactor UI/UX in UI/UX. `Serves:` names the feature or concept; `Changes:` is `<screen>/screen` for an item on one screen and `flow <title>` otherwise; `Blocks:` comes from the items it waits on. Header lines are written only when the backlog has a Category column.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): The refactor hook is the refactor run's `accepted` mark in its `run.json`: once set, a Refactor UI/UX feature proposes on the Backlog step as a Feature does. PL-199 adds the Accept refactor button that sets it.

```gherkin
Scenario: A feature ends in proposed backlog items
  Given the feature "Daily streak" has an accepted spec and wireframes in two slices
  When the person opens its Backlog step
  Then its slice is proposed as backlog items, each with its scope, and the next slice as one more
  And nothing is written to BACKLOG.md yet
```

## Desired user experience and UI

The Backlog step's center is one item list. Before confirm it shows the proposal: a line naming the source ("Proposed from the spec at revision 7f3a2c1, 3 items"), then one card per item with its title, screens, scenario count and the scope lines Size, Waits on, Assumptions, Not in this item. Each card has Edit and Drop. Edit opens the item in the right pane: title, scenarios and scope lines as fields, with Save and Cancel. A dropped card folds to one line with Undo. The footer names where it goes and how many: "Write 2 items to BACKLOG.md in app" and Cancel.

After confirm the same list shows the written items with their IDs and status, each expandable to its work orders with their build state. The concept canvas's Make a backlog and an accepted refactor's board open this step. See wireframe.html.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): A feature proposes its items when its Backlog step opens with nothing proposed or written, also when its plan already ran. Cancel discards the proposal, and the step then does not propose again on its own: the order list says the orders belong to no item yet and offers Propose items.

## Definition of done

```gherkin
Scenario: A feature proposes scoped items
  Given the feature "Daily streak" has an accepted spec and wireframes in two slices
  When the person opens its Backlog step
  Then the agent's items for the slice being built and one item for the next slice are proposed
  And each spec scenario of the slice is in exactly one item
  And each shows Size, Waits on, Assumptions, Not in this item and the spec revision

Scenario: Edit, drop and confirm
  Given the proposal for "Daily streak" lists three items
  When the person retitles one, drops another and presses Write 2 items
  Then BACKLOG.md gains two rows, one with the new title
  And each new work folder holds item.md, wireframe.html and its scenarios
  And the dropped item is in neither

Scenario: Nothing is written before confirm
  Given a proposal is shown on the Backlog step
  When the person leaves the step without confirming
  Then BACKLOG.md and work/ are unchanged

Scenario: Written once
  Given the proposal for "Daily streak" was written
  When Write is sent again after a server restart
  Then no row or folder is added
  And the step lists the two written items

Scenario: A concept uses the same surface
  Given a concept with a spec on the concepts canvas
  When the person chooses Make a backlog
  Then the concept's Backlog step opens with its proposal
  And no separate confirm sheet appears

Scenario: An accepted refactor reaches the same step
  Given a Refactor UI/UX feature that is accepted and has a spec and wireframes
  When its Backlog step opens
  Then its items are proposed on the same item list

Scenario: Work orders are not a second list
  Given two items were written for "Daily streak"
  When the person opens its Backlog step
  Then the list shows those two items with their IDs
  And each item's work orders show inside it
  And no separate work order list is shown

Scenario: The written backlog passes its check
  Given the project's BACKLOG.md has a Category column and finished rows
  When the items are written
  Then each row sits at its category's place above the finished rows
  And each item.md carries Category, Serves and Changes
  And node work/check.mjs passes
```
