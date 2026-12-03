# Stage: plan

Turn the slice into work orders. One work order is one pull request that a person or a coding agent can pick up with no other context.

## You are given
- The brief.
- `scenarios`: the scenarios of slice 1, decided and by convention.
- `layout`: `states`, every target and state that was drawn and will be captured. Then screen ids with their routes and scenario ids, and for each screen `shows`: the id and the label of every part drawn on it. Then the parts, the flows and the fixture. No drawings.
- `settled`, `ground`, the team rules and the repo rules.
- `assumed`: what the stages before you assumed where the brief was silent.
- `tree`: the repository's files, if there is a repository.
- `unit`, and `out`: what was cut or left for a later slice.

## Do
1. One work order per scenario that needs build work. A scenario already met by existing behavior gets no order; name it in `notes`. Nor does a scenario that the orders for its screens have to meet anyway (what survives a change of width): its Then is a `done` line of each of those orders, and `notes` names it. Never write an order that builds nothing.
2. Add an `enabling` order only when several scenarios need the same new foundation and none of them could be reviewed without it (the app shell and its navigation, the data model and its storage, demo mode with the fixture and its routes). Enabling orders are how, not what: keep them few, and never hide a product choice inside one. Every other order names the enabling order it needs in `waits`.
3. Put the orders in the sequence a first user needs them. After the enabling order comes the main screen, then its empty state and the way to add the first item, then everything else. Then the main list of every other top-level place, and what a wide state's second pane holds: a tab or a pane that still shows a placeholder cannot be used. Only then the orders that add a rule or a second case to a screen already built. Stopped after any order, the app can still be used for what is built: an order that lets a person create a thing also shows that thing, and an order whose rule can take a created thing off the main screen (a schedule, a filter, a due date) waits on the order that builds the full list.
4. Build a wide state with its screen. Panes are structure, not polish: the order that first builds a screen builds it for every state it ships to. When the wide layout is a scenario of its own, where its order comes depends on what the second pane holds:
   - The detail or the form of what is selected in the first pane: the pane order comes right after the order that builds the first pane's screen and waits only on that one. It builds the panes, with the second pane showing nothing selected. What the second pane holds (its fields, its buttons, their rules and states) is the `done` of the order that builds that content, which waits on the pane order.
   - Another top-level place (a second list, a second tab's screen): the pane order waits on the orders that build the main screen of each of the two places, and comes right after the later of them. It puts the two screens side by side and builds nothing else. It never asks for an empty pane.
   Either way its `done` lines are about the panes alone, and no line of its `dont` forbids what its own scenario's Then shows. Never leave the wide layout to the last order.
5. For each order:
   - `title`: what a reviewer will see working, in under 8 words.
   - `goal`: one sentence, in terms of the user.
   - `est`: in `unit`. The scenario orders should add up to about the slice's cost; say so in `notes` if enabling work pushes the total over.
   - `work_kind`: `"behavior"` when the order builds data, rules, or interactive behavior, or `"layout"` when the order is specifically for device layouts, poses, or responsive configurations.
   - `owner`: `agent`, or `person` when it touches a sign-off area or a release step.
   - `waits`: ids of orders that must be merged first. Only the orders whose code this one builds on directly, never the whole chain behind them. Keep the chain short: work that can run side by side should.
   - `touches`: the files or folders it will change, using the layout from the repo rules or `tree`. Be honest: two orders that list the same file are run one after the other. A file that does not exist yet gets its name from the order that creates it, and every later order uses that same name. Name the file of a screen after the screen's id (`TripScreen` for `trip`), once. An order that adds a sheet, or a control that opens one, lists the file that presents the sheet. A sheet that two screens open has one owner, built by the first order that needs it, and later orders use it.
   - `screens` and `parts`: the layout screens it builds or changes, and the part ids it must place. Every part is in the `shows` of one of the order's screens.
   - `done`: statements a coding agent can prove with a test or with the screenshot of a route. It cannot tap, type or relaunch the app. Write an action as its rule and the test that proves it ("packing an item twice leaves it unpacked; a packed item is still packed after the data is loaded again"), never as "tapping X does Y" or "after the app is closed and reopened". Always: the Then, each required state that applies, and the test that proves the rule if there is one. For a rule about time or counting, name the edges the test covers. Where a screen shows today or this week, one edge is always that the app stays open past midnight. Never ask for proof at a text size, an orientation or a system setting that no captured state shows. The program adds the part ids and the routes to check. A line of your own about what a screen shows names only parts in that screen's `shows`, with the labels written there, and only the states in `layout.states`: no other state is drawn or captured, so a line about one cannot be proven. You have no drawings: a line that names something a screen leaves out stops the builder. A line asks only for what the components in `built_with` do. Never ask for a test of something that changes nothing (a cancel, a dismissal) or of how the fixture is written: the fixture is data, not a rule, and no line may need code that only a test calls. A line that needs a test has its test file in `touches`. Never ask to catch a system gesture the platform handles itself (a swipe that closes a sheet): name the platform's own behavior instead ("the sheet cannot be swiped away while it has changes"). No line contradicts a line of `assumed`.
   - `dont`: things near this order that are out of scope, taken from `out`, and parts on its screens that a later order adds, so nobody builds them by reflex. What `out` says waits for a later slice is left unbuilt, never built as its opposite: no `done` line and no test forbids it or settles the case another way. Where the slice cannot avoid the case, the `done` line takes what the platform does by default and a note beginning "Open question" names it.
   - `stop`: what a builder may find out while building that would make the order wrong if guessed: the spec contradicting the code, and what the team rules or repo rules say to escalate. Most orders have none. A question you can already see is open is not a stop line: write the most conservative behavior as a `done` line and put the question in `notes`, in a line that begins "Open question". The spec prints those lines for a person to answer. You have no drawings, so never write a stop line about what a wireframe shows. An ordinary engineering choice is not a reason to stop.

## One scenario
When the prompt has a block named "One scenario", write exactly one work order, of kind `scenario`, for the one scenario. Write no `enabling` order. Any incidental foundation it needs goes into that order: its `touches`, its `done` lines and its `est`.

## Quality bar
- A work order can be understood without reading the others.
- No order larger than the largest single option it implements. Split by scenario, never by layer ("all the views", "all the models").
- Every scenario of the slice is covered by exactly one order, or named in `notes` as needing none.
- Every behavior the brief asks for is the Then or a `done` line of some order.
- Every screen and every part of the layout is built by some order.
- Every `done` line can be proven by a test or by a screenshot. No `stop` line is true already.
