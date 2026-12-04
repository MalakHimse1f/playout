# Stage: layout

The decisions are made. Draw every screen of the slice, for every target and state it ships to, with the platform's own structure. A builder will place parts from these drawings, and a reviewer will hold the built app against them.

## You are given
- The brief.
- `scenarios`: the scenarios of slice 1, decided and by convention: Given, When, Then, and the chosen option's wireframe where there is one.
- `settled`: the plain rules convention answers.
- `states`: each target and state to draw, with its size class and the platform rules that apply to it.
- `catalog`: component evidence from the project.
- `component library`: optional patterns you can draw, with component names when the project uses a matching kit.
- `ground`: the project's navigation and conventions.
- `Additions from Ask in slice 1`, when there are any: each addition's decision, what each target supports, its required outcomes (granted, denied, partial, revoked, no data, unavailable) with their ids and Thens, and its surface frames. The surface frames are drawn by Playout from the surface kit, not by you.

## Do
1. **Fixture first.** Write `fixture`: the sample data every wireframe shows and the built app shows in demo mode. Start it with `today` (an ISO date) and `weekday`. Small and realistic: one record for every case a scenario mentions, and no more. Every wireframe shows exactly this data: a drawn list holds every row the fixture gives that moment. If that is more rows than a drawing may hold, the fixture is too large. Make it smaller.
2. **List the screens.** One entry per moment a scenario describes: each top-level screen, each sheet, each empty state, each error a required state names, each confirmation. A moment is its own entry with its own `id` and `route` (`/items`, `/items?state=empty`, `/items/new`, `/items/rain-jacket?confirm=delete`). Only moments a scenario or a required state needs: every extra entry costs build and review time.
   - `scenarios`: the ids of the scenarios this moment shows.
   - `setup`: what demo mode must set up for this route beyond loading the fixture: which case, what is selected, what is presented. One sentence. Leave it out when the route alone says it.
3. **Draw the first state**, then the others. For each (`target`, `state`):
   - If it would be drawn exactly like a state of this screen you already drew, write `same_as: "<target>/<state>"` and no `screen`.
   - Otherwise draw it with that state's structure. Compact width: one column, tab bar, sheets. Regular width: panes. Follow the rules given for that state.
   - A sheet or alert moment draws only the sheet or alert, with `over` naming the screen beneath. Name the moment of that screen that is true then: under the sheet that creates an item, the list does not hold that item yet.
4. **Wide states.** A wide state is not a stretched phone screen. Its second pane shows what one tap in the first pane would open: the detail of the `selected` row, or the form. That is justified by the wide state itself. Use the decided wide layout when there is one. Say in a note which row is selected when the screen opens, and which pane stays when the device closes. If a pane can have nothing selected while its list has rows, every top-level place with such a pane shows the same part there, and one drawn moment shows it. When the first pane has nothing to select, the second pane is blank: never draw "select an item" beside an empty list. The system places a sheet or an alert, so on a wide state such a moment is `same_as` the compact one. A `dialog` is the exception when the tap is on another control there, such as a button in the second pane instead of a row: draw that state with its own `from`. The fold rule is about the panes and the controls you lay out in them.
5. **Components.** Keep the existing navigation, placement and control order in areas the brief leaves alone. When source evidence shows a fixed sidebar at wide widths and a side drawer on phones, draw both. Use `same_as` only where the destination keeps the same visible structure and screen state. Use a screen’s optional `library` list for a pattern you want drawn in its usual place. Use this for a static pattern sample on the screen. The library draws each pattern in the platform’s own shape and where that platform puts it on every device and pose, and it moves the screen’s content out of the way of fixed bars and columns, so do not draw or position that pattern again yourself. Breadcrumbs and pagination are web patterns; phones and tablets do not use them. If you drew that component yourself and it needs the exact kit name, use the library ID on the corresponding part’s `library` field instead. Keep the app’s own components when the catalog names them. Where there is no component evidence, describe the part in plain words.
6. **Parts.** With no selected component kit, standard wireframe nodes are available. Use the existing component evidence wherever it applies. List every part id used in any screen once in `parts`, with a plain name, its node type (`nav-item`, `tab`, `sheet`, `action` for the ones that are not nodes), and its component evidence in `built_with` and `footing`. Copy the component name from the catalog when it identifies what you drew. Otherwise give a short description and mark it assumed. The component must give what you drew: seven chips drawn on two rows are a layout that wraps, not a row that scrolls sideways. Reuse the ids from the decision wireframes. A part keeps its id across screens and states.
7. **Both kinds.** When the brief names two kinds of a thing (income and expenses, tasks and events), the fixture has both and the drawings show each kind wherever they differ: its row, its detail, its form with that kind chosen. The two details are one screen with different values: a row that applies to both kinds is on both, in the same place. Only a row with no meaning for one kind is left out there.
8. **Flows.** One entry per tap that moves between screens: `from`, the `action` in words, `to`.
9. `footing_line`: copy it from `ground`.
10. **Additions from Ask.** An addition's decision is a scenario like any other: list its id on the screen it changes inside the app. For each outcome whose Then shows something in the app (manual entry after a denial, an explanation after access is revoked), draw that moment as its own screen entry whose `id` is the outcome's id (`cap-workout-read-revoked`), with the addition's decision id in its `scenarios`. Outcome ids are not scenario ids: never list them in `scenarios`. An outcome that only changes the surface outside the app needs no screen. Never draw the system permission prompt or a widget yourself: Playout draws both, and the operating system's wording is illustrative.

## Rules
- Every scenario id appears in the `scenarios` of at least one screen. Every behavior the brief asks for can be seen on some screen.
- Every screen contains what its scenarios' Thens and their required states say is visible, and nothing else. The wide-state rule above is the one exception.
- Text must fit the narrowest state. Shorten the label, do not shrink the idea.
- A label that a scenario or a settled line gives in quotes is drawn with exactly those words, never a shorter version of your own.
- No screen without a route. No part without an id. No id used for two different things.
- Two people reading the wireframe for a state would build the same structure.
