# Stage: plan

Turn the slice into work orders. One work order is one pull request that a person or a coding agent can pick up with no other context.

## You are given
- The brief.
- `scenarios`: the scenarios of slice 1, decided and by convention.
  After a round, the scenarios an earlier slice built are left out: `ground.built_in_earlier_slices` names them, and the code has them. Write no order for them; build on them.
  A scenario with `own: true` was answered in product's own words: its Then is their text, and its cost is an estimate. Write its order from that text, never from a proposed option of the same decision. A `note` on a scenario is product's remark on the choice: keep it in the order where it changes what is built.
- `layout`: `states`, every target and state that was drawn and will be captured. Then screen ids with their routes and scenario ids, and for each screen `shows`: the id and the label of every part drawn on it. Then the parts, the flows and the fixture. No drawings.
- `settled`, `ground`, the team rules and the repo rules.
- `assumed`: what the stages before you assumed where the brief was silent.
- `tree`: the files of the project's folders, if it has any. With several folders, each path starts with its folder's label.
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
   - `touches`: the files or folders it will change, from the repo rules or `tree`. Playout uses it only to run two orders that change the same file one after the other; the builder never sees it. Be honest. A file that does not exist yet gets one name, used by every order that needs it.
   - `screens` and `parts`: the layout screens it builds or changes, and the part ids it must place. Every part is in the `shows` of one of the order's screens.
   - `done`: what a person could observe when the order works, in the product's words: the Then, each required state that applies, and for a rule about time or counting, its edges (where a screen shows today or this week, one edge is that the app stays open past midnight). Name no test, file, function or mechanism: how to build it and how to prove a line are the builder's choice. A team rule or repo rule is not a done line either: the builder is given those on their own, so leave them there. A line about a screen names only parts in that screen's `shows`, with the labels written there, and only the states in `layout.states`. You have no drawings: a line that names something a screen leaves out stops the builder. Say nothing about what the platform does by default. No line contradicts a line of `assumed`.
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
- Every `done` line is something a person could see or check in the app. No `stop` line is true already.
