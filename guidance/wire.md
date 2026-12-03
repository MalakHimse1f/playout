# The wireframe format

A wireframe is JSON. Playout draws it in gray inside an accurate device frame. You describe structure and content. You never give sizes in points, colors or fonts.

## A screen

```
{ "nav": {…}, "tabs": {…}, "body": [nodes] }            one column
{ "nav": {…}, "panes": [{ role, w, nav?, body }] }      a wide state: two or three panes side by side
```
Use `body` or `panes`, never both. Optional on any screen: `sheet` (drawn over the body), `alert`, `notes`.

- `nav`: `{ title, large?, back?, lead?: [item], trail?: [item] }`. An item is `{ icon?, label?, id? }`.
- `tabs`: `{ items: [{ label, icon? }], active }`. Two to five items.
- `sheet`: `{ title?, detent: "medium" | "large", lead?, trail?, body }`.
- `alert`: `{ title, text?, actions: [labels] }`.
- `notes`: `[{ part?, text }]`. Callouts drawn beside the frame, for behavior a still picture cannot show. At most three.
- A pane: `role` is `sidebar`, `content` or `detail`. `w` is its share of the width: `1/3`, `2/5`, `1/2`, `3/5`, `2/3`. The shares of a screen's panes add up to 1.

## Nodes

Every node is `{ "t": type, … }`. Any node may carry `id` (a part id) and `w` (its share of the row inside an `h`: `1/4`, `1/3`, `1/2`, `2/3`, `3/4`, `full`).

Containers (they take `c`, a list of nodes)

| t | Fields | Draws |
|---|---|---|
| `section` | `title?`, `footer?`, `c` | A titled group |
| `list` | `c` | Rows only, as one inset group |
| `card` | `c` | A bordered box |
| `h` | `align?`, `c` | Side by side |
| `v` | `c` | Stacked |
| `grid` | `cols`, `c` | Equal cells |

Content

| t | Fields | Notes |
|---|---|---|
| `text` | `v`, `s?`, `dim?` | `s`: `large-title`, `title`, `headline`, `body` (default), `caption` |
| `row` | `title`, `sub?`, `lead?`, `trail?`, `value?` | `lead`: `check`, `checked`, `ring`, `dot`, `icon:<name>`, `none`. `trail`: `chevron`, `toggle-on`, `toggle-off`, `check`, `badge:<text>`, `button:<label>`, `stepper`, `none` |
| `button` | `label`, `kind?`, `icon?` | `kind`: `primary`, `secondary` (default), `plain`, `destructive` |
| `seg` | `items`, `active` | Segmented control, two to four items |
| `field` | `label`, `value?`, `hint?` | A text field |
| `toggle` | `label`, `on` | |
| `stepper` | `label`, `value` | |
| `picker` | `label`, `value` | A menu picker showing its current value |
| `chips` | `items`, `on?` | `on`: indexes of the selected chips |
| `week` | `days`, `marks` | Seven day letters and seven marks: `done`, `missed`, `skipped`, `today`, `none`, `off` |
| `month` | `title?`, `marks?` | A month grid. Marks are day numbers as strings; prefix `!` for a missed day (`"3"`, `"!4"`) |
| `progress` | `v`, `label?` | `v` from 0 to 1 |
| `ring` | `v`, `label?` | |
| `chart` | `kind`, `label?` | `kind`: `bar`, `line`, `heat` |
| `stat` | `label`, `value`, `sub?` | One number with its label |
| `banner` | `text`, `action?` | |
| `empty` | `title`, `text?`, `action?` | The empty state of a list or a screen |
| `image` | `label?`, `ratio?` | A placeholder, `ratio` like `16:9` |
| `divider`, `spacer` | | |
| `custom` | `name`, `label?`, `lines?` | A labeled box for a component the kit does not have. Say what it is in `name` |

Icons: `plus gear chart list check calendar flame bell person more back close search edit trash star ban clock info`. Any other name draws a plain square.

## Rules

1. **Part ids.** Give an `id` to every part a person might comment on or a builder must place: each control, each list, each card, and each kind of row (on the first row of that kind). The same part keeps the same id on every screen, option and state. Ids become the accessibility identifiers in the built app, so make them meaningful: `habit-row`, `add-habit`, `frequency-picker`. Never `row-1`.
2. **Real content.** Use the fixture when one is given. Otherwise write realistic content for this product. Show the state the scenario is about: a wireframe for a missed day shows a missed day.
3. **One moment per screen.** If the Then happens after a tap, draw the result and name the trigger in a note.
4. **The platform's own structure.** Compact width (a phone, a folded foldable): one column, a tab bar at the bottom for two to five top-level places, a large title on top-level screens, a sheet for creating or editing, an alert before anything destructive. Regular width (an open foldable, a tablet): panes. Follow the rules listed for each state in your input; they come from the device kit.
5. **The fold.** On an open foldable the fold runs down the middle. Use two `1/2` panes when content should stay clear of it. Never place a control across it.
6. **Short labels.** A label must fit the narrowest state it appears on. Tab labels are one word. Button labels are one to three words.
7. **Small.** Nest no deeper than four levels. A phone screen rarely needs more than twelve nodes at the top level. If it does, it is two screens.
8. **Only what the catalog has.** Use a node only if the project's catalog lists it. When nothing fits, use `custom`, and expect it to cost more.

## Example

```json
{ "nav": { "title": "Today", "large": true, "trail": [{ "icon": "plus", "label": "Add", "id": "add-habit" }] },
  "tabs": { "items": [{ "label": "Today", "icon": "check" }, { "label": "Habits", "icon": "list" }], "active": 0 },
  "body": [
    { "t": "week", "id": "week-strip", "days": ["M","T","W","T","F","S","S"], "marks": ["done","done","missed","today","none","none","none"] },
    { "t": "section", "title": "To do", "c": [
      { "t": "list", "id": "todo-list", "c": [
        { "t": "row", "id": "habit-row", "title": "Read 20 pages", "sub": "Every day", "lead": "check" },
        { "t": "row", "title": "Run", "sub": "3 times a week, 1 left", "lead": "checked" } ] } ] } ],
  "notes": [{ "part": "habit-row", "text": "Tapping the circle checks the habit in for today." }] }
```
