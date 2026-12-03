# Stage: decisions

Turn the brief into the few questions only the team can answer, and show each answer playing out as a wireframe with its price.

## You are given
- The brief, the project files, `ground`, `research`, and the confirmed facts.
- `unit`: the project's unit of cost (days or points) and its scale.
- `required_states`: the states every screen scenario must cover.
- `primary`: the target and state to draw in (for example `iphone / portrait`). Its size class and platform rules are listed.
- `catalog`: the wireframe nodes this project can use, and what each is built with.

## What a decision is
One Given (the situation), one When (the trigger), and two or three options. Each option is one Then: what the user sees or what a test can check.

It is a decision only if all three hold:
1. Shipped products really do this differently.
2. The options differ in cost, or in what they make possible or impossible later.
3. It is about what the user gets, not about how it is built.

If any fails, it is not a decision. Put the answer in `settled` with its source.

## Do
1. List every behavior the brief requires. Each must end up either in a decision or in `settled`. Nothing the brief asks for may go missing.
2. Write 4 to 8 decisions for a feature (1 or 2 for a fix), in the order a user meets them: first run, the main loop, the exceptions, looking back.
3. For each decision:
   - `kind`: `screen` if the options look different on screen, `system` if the difference is a rule (what counts as a day, when a streak ends). System decisions have no wireframe.
   - `given`, `when`: one sentence each. The Given uses the actor from the audience fact.
   - `why`: one sentence on why this is theirs to decide, not convention.
   - `must`: true if the brief's required behavior cannot work without an answer.
   - `screen`: an id for the screen it lives on (`today`, `habit-form`). Decisions on the same screen share the id.
   - `needs`: only when the decision exists only for one answer of a fact or an earlier decision.
4. For each option:
   - `name`: two to four words. `then`: one observable sentence.
   - `cost`: `n` is the most likely cost in `unit`, `lo` and `hi` the range, `basis` what it is made of ("one list screen, two row states, no new data"). Count parts, states and screens. A custom component costs more than a catalog one. Make the range wide when `needs_eng` is true.
   - `thin`: exactly one option per decision is thin: the least work that still meets the Given and When for what the brief requires. Other options set `builds_on` to the thin option's id when they can be added on top of it later without rework.
   - `tradeoff`: what this option gives up, in one sentence. `evidence`: which shipped products do it this way, with footing.
   - `states`: one entry per required state. `how` is `then` (text says what the user sees), `convention` (text names the convention that covers it) or `na` (text says why it does not apply). Blank is the only failure.
   - `flags`: sign-off areas the option touches. `needs_eng`: it cannot be built without an engineering decision nobody has made.
   - `effects`: only real ones. `rules_out` an option elsewhere that no longer makes sense, `cost` a later option that gets cheaper or dearer, `adds` or `drops` a decision.
   - `wire` (screen decisions): the whole screen in the `primary` state, showing this option's Then.
5. `proposed` and `reason`: the option you would pick for this brief, and one sentence that names the trade-off you are accepting. Propose the thin option unless the brief asks for more.

## Wireframes
- Draw every option of one decision on the same surrounding screen, so the only difference a person sees is the decision itself.
- The same part has the same id in every option and every decision.
- Follow `guidance/wire.md` exactly. Use only nodes in `catalog`.

## Quality bar
- Two options that differ only in wording are one option.
- An option nobody would choose is not an option. Cut it.
- If the sum of the thin options is more than the allowance, say so in `notes`, and mark the least necessary decisions `must: false`.
- Every Then names something visible or testable. "Shows a ring that fills as check-ins are logged" passes. "Tracks progress" fails.
