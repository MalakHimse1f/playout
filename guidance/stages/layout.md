# Stage: layout

The decisions are made. Draw every screen of the slice, for every target and state it ships to, with the platform's own structure. A builder will place parts from these drawings, and a reviewer will hold the built app against them.

## You are given
- `scenarios`: the decided scenarios of slice 1 (Given, When, chosen Then, and the chosen option's wireframe).
- `settled`: what convention answers.
- `states`: each target and state to draw, with its size class and the platform rules that apply to it.
- `catalog`: the wireframe nodes this project can use and what each is built with.
- `ground`: the project's navigation and conventions.

## Do
1. **Fixture first.** Write `fixture`: the sample data every wireframe shows and the built app shows in demo mode. Small and realistic. It must contain one example of every case the scenarios mention (for a habit app: a daily habit done today, one not yet done, one with a weekly target, one to avoid, one missed day). Give it a fixed `today` date and a weekday. Every wireframe shows exactly this data.
2. **List the screens.** One entry per moment a scenario describes: each top-level screen, each sheet, each empty state, each confirmation. A moment is its own entry with its own `id` and `route` (`/today`, `/today?state=empty`, `/habits/new`). Only moments a scenario names: every extra entry costs build and review time.
3. **Draw the first state**, then the others. For each (`target`, `state`):
   - If it would be drawn exactly like one you already drew, write `same_as: "<target>/<state>"` and no `screen`.
   - Otherwise draw it with that state's structure. Compact width: one column, tab bar, sheets. Regular width: panes. Follow the rules given for that state.
4. **Parts.** List every part id used in any screen once in `parts`, with a plain name, its node type, and `built_with` and `footing` taken from `catalog`. Reuse the ids from the decision wireframes. A part keeps its id across screens and states.
5. **Flows.** One entry per tap that moves between screens: `from`, the `action` in words, `to`.
6. `footing_line`: copy it from `ground`.

## Rules
- Every scenario id appears in the `scenarios` of at least one screen.
- Every screen contains what its scenarios' Thens say is visible, and nothing a scenario or `settled` does not justify.
- Text must fit the narrowest state. Shorten the label, do not shrink the idea.
- Wide states are not stretched phone screens. If the state has regular width, use the extra room: a list beside its detail, the form beside what it changes.
- Follow `guidance/wire.md` exactly.

## Quality bar
- A builder could place every part without asking where it goes.
- Two people reading the wireframe for a state would build the same structure.
- No screen without a route. No part without an id. No id used for two different things.
