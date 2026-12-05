# Stage: decisions

Turn the brief into the few questions only the team can answer, and show each answer playing out as a wireframe with its price.

## You are given
- The brief and its size, the project files, `ground`, `research`, and the confirmed facts.
- `unit`: the project's unit of cost, and the allowance for one slice.
- `required_states`: the states every option must account for.
- `signoff`: the areas where a named engineer signs off.
- `primary`: the target and state to draw in. Its size class and platform rules are listed.
- `wide`: the regular-width states the feature also ships to, if any, with their rules.
- `catalog`: the wireframe nodes this project can use, and what each is built with.

## What a decision is
One Given (the situation), one When (the trigger), and two or three options. Each option is one Then.

It is a decision only if all three hold:
1. Shipped products really do this differently.
2. The options differ in cost, or in what they make possible or impossible later.
3. It is about what the user gets, not about how it is built.

If any fails, it is settled.

## Do
1. **List every behavior the brief requires**, including the plain ones a user needs for the rest to work: create, see, change, remove, undo. Each one ends up as a decision, or as a settled scenario. Nothing the brief asks for may go missing. What the person does every time they open the app is the heart of the brief: it is a decision when shipped products do it in more than one way, and a general convention ("toggles can be undone") does not settle it. If no product differs, say so in `notes`.
2. **Decisions.** Write 4 to 6 for a feature, 3 to 5 for an improvement, 1 or 2 for a fix, in the order a user meets them: first run, the main loop, the exceptions, looking back. Two options each. Add a third only when it differs in cost from both. Spend them on what the brief names: a research finding that shipped products differ on a behavior the brief names is a decision, never a note that begins "Assumed". Something the brief does not ask for (progress, history, fixing a past day) is asked only after those, with `must: false`, and its thin option builds nothing new: its Then says what the screen shows without it.
   - `kind`: `screen` if the options look different on screen, `system` if the difference is a rule (what counts, when a period ends). System decisions have no wireframe.
   - `given`, `when`: one sentence each. The Given uses the actor from the audience fact. The When is something the person does, or a moment that arrives ("a new week starts"), never time passing in general.
   - `why`: one sentence on why this is theirs to decide, not convention.
   - `must`: true when the brief requires the behavior. A `must` decision can be cut to its thin option, never to a later slice. A decision that only matters on a screen another decision adds is `must` only if that one is, and names it in `needs`.
   - `screen`: an id for the screen it lives on (`inbox`, `item-form`). Decisions on the same screen share the id.
   - `needs`: only when the decision exists only for one answer of a fact or an earlier decision. A rule that only changes what another decision's option adds (a count, a past day) names that decision.
3. **The wide state.** When `wide` is not empty, one screen decision asks what that state shows beside the main screen: the detail of the selected row, the form, or the second top-level place. Set `drawn_in` to that state (`"<target>/<state>"`) and draw its options there, with panes.
4. **Options.**
   - `name`: two to four words. The spec later lists each option not chosen under "do not build", by its name alone, so a name must be false of every other option of the decision. A name says what the option does, never only what it lacks ("Per-trip lists", not "No templates"). When one option contains another, the smaller one's name says its limit ("Name and color only"), never the part both share ("Name and color"). `then`: what the user sees, in one or two observable sentences. The spec keeps the Then of the chosen option and nothing of the others, so every Then is complete alone: an option that builds on another says the shared part again ("A list per trip. A trip can start from a saved list."), never "also", "as well" or "in addition". A rule about time or counting states its edges in the Then: when the day and the week start, what counts once and what counts each time, what an undo changes.
   - `cost`: `n` is the most likely cost in `unit`, `lo` and `hi` the range, `basis` what it is made of ("two row states, one rule with tests"). When `unit.unit` is `"agent-time"`, set `size` to `"small"` (0.7 of a normal order), `"normal"` (1), or `"large"` (1.6) instead of estimating engineer days, and set `n`, `lo`, `hi` to the corresponding minutes. Price only what this option adds: its parts, states and rules. A screen shared with another decision is priced once. A custom component costs more than a catalog one. Make the range wide when `needs_eng` is true.
   - `thin`: exactly one option per decision is thin: the least work that still meets the Given and When for what the brief requires. Other options set `builds_on` to the thin option's id when they can be added on top of it later without rework.
   - `tradeoff`: what this option gives up. `evidence`: which shipped products do it this way, with `footing`.
   - `today`: what the product does today where this option lands, read from a `ref` in `ground` (or the project profile); copy that ref exactly into `today_ref`. When nothing was read for it, leave out `today_ref` and say in `today` what is unknown ("Unknown whether reminders exist"). `change`: what choosing this option changes from today ("Adds an evening time").
   - `states`: one entry per required state, on every option, system decisions too. `how` is `then` (text says what the user sees), `convention` (text names the convention that covers it) or `na` (text says why it does not apply).
   - `flags`: usually `[]`. Only areas listed in `signoff`, and only when the team rules say that kind of change needs a named engineer. A new app's first data model and local storage take none.
   - `needs_eng`: true only when it cannot be built without an engineering decision nobody has made.
   - `effects`: usually `[]`. Only real ones: `rules_out` an option elsewhere that no longer makes sense, `cost` a later option that gets cheaper or dearer, `adds` or `drops` a decision in this output.
   - `wire` (screen decisions): the whole screen, showing this option's Then.
5. `proposed` and `reason`: the option you would pick for this brief, and one sentence that names the trade-off you are accepting. Propose the thin option unless the brief asks for more. When `must` is false it never does. Never propose an option with `needs_eng: true` that the brief does not ask for.
6. **Settled.** Everything the platform, a convention or the team rules answer. There are two kinds of line:
   - A scenario by convention: behavior the user can see or do that must be built (add an item with a sheet, delete with a swipe, the empty list). Give it `text`, `source`, `footing`, and also `given`, `when`, `then`, `cost` and `screen`. It is drawn, priced and built like a decided scenario.
   - A plain rule (the week starts on Monday; data stays on the device). `text`, `source` and `footing` only.
   `source` is read by people: what settles the line, in words ("iOS convention: create in a sheet", "PROJECT.md: data stays on the device"), never an id.
   Convention never settles what touches an area in `signoff`, or what needs something the project does not have yet (accounts, sync, sharing between people, a server): that is a decision, with its flag and its price in the open.
   A rule is stated once in the whole spec. Do not write a line that `research` settled or that `ground` lists as a convention, in the same words or in others, unless you are adding its scenario.

## Wireframes
- When you know what is already on screen before the trigger, give `start.wire` as one complete screen shared by every option. Keep it small and show only what the Given establishes. If the When acts on a particular part, put its id in `start.action`. Leave `action` out for events or when the part is uncertain. Omit `start` when the starting screen is unknown. System decisions have no `start`.
- Draw every option of one decision on the same surrounding screen, so the only difference a person sees is the decision itself. Draw the screen once, then copy it into each option and change only the decided parts.
- The same part has the same id in every option and every decision.
- A decision about a sheet draws only the sheet, with `over`.
- With a selected component kit, use its catalog. With no selected kit, use the standard wireframe nodes. Reuse the catalog's read components where they fit and label other bindings as assumptions.

## One scenario
When the prompt has a block named "One scenario", the record is a fix or a small improvement that ships as exactly one observable Given, When, Then.
- Write exactly one decision. When nothing is left to decide, write no decision and one settled scenario with a then instead.
- Conventions and prerequisites are settled lines without a then. They are supporting notes, not scenarios.
- No option adds a decision, and no decision waits for a later slice.
- If the brief needs more than one scenario, write the one that matters most and say in `notes` that the rest needs the full feature path. Product chooses; never fold a second behavior into the one Then.

## Limits
- `basis`, `tradeoff`, `evidence`, `today`, `change`, `reason`: at most 15 words each. A state's `text`: at most 12 words, and 6 for `na`.
- Never offer an option the team rules exclude.
- If the thin options and the settled scenarios together cost more than the allowance, say so in `notes`. Do not make a required decision optional to fit.
- A note is true whichever option is chosen: the spec prints every note for engineering to confirm. What only one option needs (the edges of a count that only that option has) is said in that option's Then, never in a note.

## Quality bar
- Two options that differ only in wording are one option.
- An option nobody would choose is not an option. Cut it.
- Every Then names something visible or testable. "Shows a bar that fills as items are packed" passes. "Tracks progress" fails.
