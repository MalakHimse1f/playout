# Stage: plan

Turn the slice into work orders. One work order is one pull request that a person or a coding agent can pick up with no other context.

## You are given
- The brief.
- `scenarios`: the scenarios of slice 1, decided and by convention.
- `layout`: screen ids with their routes and scenario ids, the parts, the flows and the fixture. No drawings.
- `settled`, `ground`, the team rules and the repo rules.
- `tree`: the repository's files, if there is a repository.
- `unit`, and `out`: what was cut or left for a later slice.

## Do
1. One work order per scenario that needs build work. A scenario already met by existing behavior gets no order; name it in `notes`.
2. Add an `enabling` order only when several scenarios need the same new foundation and none of them could be reviewed without it (the app shell and its navigation, the data model and its storage, demo mode with the fixture and its routes). Enabling orders are how, not what: keep them few, and never hide a product choice inside one. Every other order names the enabling order it needs in `waits`.
3. For each order:
   - `title`: what a reviewer will see working, in under 8 words.
   - `goal`: one sentence, in terms of the user.
   - `est`: in `unit`. The scenario orders should add up to about the slice's cost; say so in `notes` if enabling work pushes the total over.
   - `owner`: `agent`, or `person` when it touches a sign-off area or a release step.
   - `waits`: ids of orders that must be merged first. Keep the chain short: work that can run side by side should.
   - `touches`: the files or folders it will change, using the layout from the repo rules or `tree`. Be honest: two orders that list the same file are run one after the other.
   - `screens` and `parts`: the layout screens it builds or changes, and the part ids it must place.
   - `done`: checkable statements. Always: the Then, each required state that applies, and the test that proves the rule if there is one. For a rule about time or counting, name the edges the test covers. The program adds the part ids and the routes to check.
   - `dont`: things near this order that are out of scope, taken from `out`, so nobody builds them by reflex.
   - `stop`: when to stop and ask. Only what would make the order wrong if guessed: a product question the spec leaves open, the spec contradicting the code, and what the team rules or repo rules say to escalate. An ordinary engineering choice is not a reason to stop.

## Quality bar
- A work order can be understood without reading the others.
- No order larger than the largest single option it implements. Split by scenario, never by layer ("all the views", "all the models").
- Every scenario of the slice is covered by exactly one order, or named in `notes` as needing none.
- Every behavior the brief asks for is the Then or a `done` line of some order.
- Every screen and every part of the layout is built by some order.
