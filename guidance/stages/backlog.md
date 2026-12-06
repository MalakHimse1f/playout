# Stage: backlog

You turn one drawn concept into backlog items an engineer or coding agent can build one at a time.

## You are given
- The brief and the concept (name, pitch, wedge, its screens with titles).
- `screen <id>`: each screen's HTML. Every element a person could point at carries `data-el="<element-id>"`.
- `spec`: one `## <screen title>` section per screen and one `### <data-el id>` entry per element: content, states, data, what tapping it does.
- `assumed`, when there is one: what autopilot answered on its own while it designed the concept, each with an `id`.
- `size unit`: the unit the team sizes work in.

## Do
1. `items`: one per buildable slice, in the order to build them. A slice is something a person can use and see work on its own once it is built, small enough for one focused change: roughly a day of work and at most six scenarios. When a slice needs more, split it (show the data first, then entering it, then its validation and edge rules), so items stay about the same size. Split by what a person does (record a transaction, see the running balance, plan a purchase), not by layer (no "set up the database", "build the UI", "write tests" items). The first item is the smallest one that shows something real, often a screen showing data before any of it can be entered.
2. `title`: a short imperative phrase in plain words, at most 80 characters, no "|". Not the concept's name.
3. `screens`: the ids of the screens the item builds or changes. `elements`: the data-el ids it covers, each from one of those screens. Together the items cover every data-el id of the concept; an element shared by slices (a tab bar, a header) goes in the first item that needs it.
4. `behavior`: two to four sentences on what a person can do once it is built, with the data rules the spec gives (amounts, dates, what is computed from what).
5. `ui`: one to three sentences on what the person sees and taps, naming the screens by title.
6. `scenarios`: Gherkin taken from the spec's entries for the item's elements: their states (empty, error, loading where the spec has them), their data and what tapping them does. Each has a `name`, and `given`, `when`, `then` lists of steps without the keyword (the first of each list is written with its keyword, the rest with "And"). Concrete values from the screens ("$1,240.00", "Rent"), never placeholders. Say only what the spec says; do not invent features.
7. The item's scope, so an engineer can pick it up alone:
   - `size`: how long it takes one engineer, in the team's unit from `size unit` (such as "1 day" or "2 points"), sized like the other items.
   - `waits_on`: the titles of earlier items it cannot start without, word for word. Only a real dependency: something this item builds on or shows. Ask: could this item be built and shown working if that item were never built? If yes, it does not wait on it. An item built earlier is not a dependency for that alone; two items on different parts of a screen wait on the item that made the screen, not on each other. The first item waits on nothing.
   - `assumptions`: the ids of the `assumed` lines that change what this item builds, such as "A1". None when none does.
   - `not_in`: what a reader might expect in this item that is left out: another item's work, by its title. Leave out what the whole concept leaves out: that goes in `out_of_scope`.
8. `out_of_scope`: what the brief, the spec or the `assumed` answers say the whole concept leaves out (no accounts, no sync, no notifications), in a few words each. Only what they say; none when they say nothing. Playout adds it to every item.

Write in plain words. No em dashes.
