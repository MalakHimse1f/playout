# Stage: items

You split one feature's accepted spec into backlog items an engineer or coding agent can build one at a time. It is the slicing a concept's spec gets (stages/backlog.md), for a feature whose scenarios are already decided: you group them, you do not write new ones.

## You are given
- The brief and the feature's title.
- `scenarios`: the slice being built, as the spec decided it: each scenario's `id`, `name` and its `given`, `when`, `then`.
- `screen <id>`: each screen Layout drew: its title, the scenario ids it serves, and its parts as drawn.
- `spec`: the accepted spec as written.
- `work orders`, when the plan ran: one order per scenario it builds (`scenario`) and the orders that lay a foundation, with what each waits on.
- `assumed`, when there is one: the assumptions the spec leaves to confirm, each with an `id`. One marked `needs_decision` changes the build and no owner has decided it.
- `next slice`, when there is one: the scenarios that wait for the next slice. They are not yours to place.

## Do
1. `items`: one per buildable slice, in the order to build them. A slice is something a person can use and see work on its own once it is built, small enough for one focused change: roughly a day of work and at most six scenarios. When the scenarios need more than one item, split them (show the data first, then entering it, then its validation and edge rules), so items stay about the same size. Split by what a person does, not by layer (no "set up the database", "build the UI", "write tests" items). The first item is the smallest one that shows something real. A slice of two or three closely tied scenarios may stay one item.
2. `title`: a short imperative phrase in plain words, at most 80 characters, no "|". Not the feature's title.
3. `scenarios`: the ids of the scenarios the item builds, from `scenarios`. Every id is in exactly one item. Never change a scenario or add one: each item's work orders are its scenarios' orders.
4. `screens`: the ids of the drawn screens the item builds or changes. None when it changes no drawn screen.
5. `behavior`: two to four sentences on what a person can do once it is built, with the data rules the spec gives.
6. `ui`: one to three sentences on what the person sees and taps, naming the screens by title.
7. The item's scope, so an engineer can pick it up alone:
   - `size`: leave it out. Playout sizes each item in the team's unit from the work orders it holds, or from Scope.
   - `waits_on`: the titles of earlier items it cannot start without, word for word. Only a real dependency: an item whose screen, data or work order this one builds on. Ask: could this item be built and shown working if that item were never built? If yes, it does not wait on it. The first item waits on nothing. When the plan ran, Playout takes the waits from the work orders instead.
   - `assumptions`: the ids of the `assumed` lines that change what this item builds, such as "A2". None when none does. Name every one marked `needs_decision` on the items it changes.
   - `not_in`: what a reader might expect in this item that is left out: another item's work, by its title. What the spec decided against is added to every item by Playout; do not repeat it.

Write in plain words. No em dashes.
