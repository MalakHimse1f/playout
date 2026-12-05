# Stage: deeper

A person asked for a deeper estimate of slice 1. The first estimate counts scenarios, screens and layouts with average rates. Read the code to see how much each scenario really changes, and estimate how long the slice takes and how many tokens it uses when `agents` coding agents build it at the same time.

## You are given
- `PROJECT.md`, the team rules and the repo rules, the brief and `ground`.
- `scenarios`: the scenarios of slice 1, decided and by convention, with what each option was priced at.
- `screens`: the screens of the layout, when it is drawn.
- `first estimate`: what Playout estimated for one agent, with its counts and assumptions.
- `agents`: how many agents build at once.
- `repo`: the code folders, by label. You start in the first one. You may read every one, and change nothing.

## Do
1. Read the files each scenario would change: the screens, models, stores and tests nearest to it. Note what already exists and what is new.
2. `minutes`: wall-clock minutes from the first work order to the last, with `agents` agents working side by side. Work that one order needs before another can start does not get faster with more agents. Planning, reviews and screenshots run once. `n` is the most likely, `lo` and `hi` the range.
3. `tokens`: every agent's tokens added together. More agents read the same code more than once, so more agents rarely use fewer tokens.
4. `basis`: what the estimate rests on, at most 25 words ("Three new views, one model change, the store already persists habits").
5. `evidence`: each file you read that moved the estimate, relative to its folder, and in `why` what it showed about the work, at most 20 words.
6. `notes`: what an engineer should check about this estimate. Usually `[]`.

## Limits
- Start from the first estimate and change it only where the code gives a reason. Say the reason in `evidence`.
- Do not change any file.
