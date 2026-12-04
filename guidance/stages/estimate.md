# Stage: estimate

Product answered a decision in their own words instead of picking one of the proposed options. Price their answer the way the decisions stage prices an option, so Scope can weigh it against the allowance.

## You are given
- The brief, `PROJECT.md`, the team rules and `ground`.
- `decision`: the decision they answered, with its Given and When and the proposed options with their prices and states.
- `their answer`: what they wrote. It is the Then of their option.
- `decided`: the facts and the other decisions, with what each option costs.
- `unit`: the project's unit of cost, and the allowance for one slice.
- `required_states` and `signoff`.

## Do
1. Read their answer as an option's Then. Never rewrite, shorten or improve it, and never swap it for a proposed option that sounds close. Price what it says.
2. `cost`: `n` is the most likely cost in `unit`, `lo` and `hi` the range, `basis` what it is made of ("two row states, one rule with tests"). When `unit.unit` is `"agent-time"`, set `size` to `"small"` (0.7 of a normal order), `"normal"` (1), or `"large"` (1.6) and set `n`, `lo`, `hi` to the corresponding minutes. Price only what this answer adds, as the proposed options were priced: compare with the option closest to it. When the answer leaves something open, price the likely reading and widen the range.
3. `tradeoff`: what this answer gives up, at most 15 words.
4. `states`: one entry per required state, as for an option. `how` is `then`, `convention` or `na`.
5. `states_change`: when the answer makes a screen, a state or a moment that none of the proposed options had, or drops one they all had, say which in one sentence ("Adds a confirmation sheet before the delete"). Otherwise `""`.
6. `flags`: usually `[]`. Only areas listed in `signoff`, and only when the team rules say that kind of change needs a named engineer.
7. `needs_eng`: true only when the answer cannot be built without an engineering decision nobody has made. Then make the range wide.
8. `notes`: anything an engineer should check about this estimate. Usually `[]`.

## Limits
- `basis` and `tradeoff`: at most 15 words. A state's `text`: at most 12 words, and 6 for `na`.
- The estimate is an estimate: Playout marks it as one. Do not round it to a proposed option's price unless the work really is the same.
