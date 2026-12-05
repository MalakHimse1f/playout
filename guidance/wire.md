# The wireframe format

A wireframe is JSON. Playout draws it in gray inside an accurate device frame. You describe structure and content. You never give sizes in points, colors or fonts, except the heights a collapsing part moves between (`behaviors`, below).

## A screen

```
{ "nav": {…}, "tabs": {…}, "body": [nodes] }              one column
{ "tabs": {…}, "panes": [{ role, w, nav?, body }] }       a wide state: panes side by side
{ "over": "<screen id>", "sheet": {…} }                   a moment that is only a sheet or an alert
```
Use `body` or `panes`, never both. With `panes`, each pane has its own `nav` and the screen has none.

- `nav`: `{ title, large?, back?, lead?: [item], trail?: [item] }`. `large` is true or false. `back` is the label of the back button, a string. An item is `{ icon?, label?, id?, disabled? }`; with an `icon` only the icon is drawn and the label is its spoken name. `disabled`: true draws it dimmed, as a control that cannot be tapped.
- `tabs`: `{ items: [{ label, icon?, id? }], active }`. Two to five items. `active` counts from 0.
- `sheet`: `{ id?, title?, detent?: "medium" | "large", edge?: "left" | "right", lead?, trail?, body }`. `lead` and `trail` are nav items, such as Cancel and Save. Set `edge` only when the experience opens a side drawer, such as the existing web sidebar over a narrow chat. A side drawer fills its host vertically and has no bottom-sheet grabber.
- `alert`: `{ id?, title, text?, style?: "alert" | "dialog", from?, actions: [{ label, role?: "destructive" | "cancel", id? }] }`. An `alert` (the default) is a card in the middle of a dimmed screen. A `dialog` is a confirmation dialog, see below.
  - `from`: the id of the control that was tapped. Every `dialog` has it, and that part is drawn on the same screen: with `over`, on the screen beneath, in each state that shows the moment. If a wide state has the tap on another control, draw that state with its own `from`.
  - A `dialog` is a small card next to that control: below it when there is room, else above, with an arrow to it. From a button in a navigation bar or a sheet's bar it covers the button. The screen behind is not dimmed. If `from` is a part drawn more than once, the card sits by the first.
  - The title is bold with the message under it (a title alone is centered). The actions are stacked, the destructive one first. List the cancel action with its id: the builder needs it. The card is drawn without it, because the system shows no Cancel in this card and a tap outside it cancels. Never write a scenario or a "done" line that needs a Cancel button in a dialog.
  - `{ "over": "trip", "alert": { "id": "delete-dialog", "style": "dialog", "from": "delete-item", "title": "Delete rain jacket?", "text": "It leaves this packing list.", "actions": [{ "label": "Delete Item", "role": "destructive", "id": "confirm-delete" }, { "label": "Cancel", "role": "cancel", "id": "keep-item" }] } }`
- `over`: the id of the screen beneath. A sheet or alert moment draws only that sheet or alert and names the screen it is presented over. Do not redraw the screen beneath.
- `notes`: `[{ part?, text }]`. Callouts drawn beside the frame, for behavior a still picture cannot show. At most three.
- `behaviors`: `[{ part, kind, from?, to?, at?, rate? }]`. How parts move as the person scrolls, drawn as a still with a small marker and played when the device scrolls. One per part, at most four. `part` is a part id on this screen, `nav` (the navigation bar), `tabs` (the tab bar) or a library pattern of the screen such as `fab`. With `panes`, `nav` moves the first pane's nav. `nav` and `tabs` are pinned already: they only `hide-on-scroll` or `show-on-scroll`. `kind`:
  - `collapse-on-scroll`: `from` and `to` are its heights in points, such as a 280 pt profile header or hero that shrinks into a 64 pt top bar. Draw the part at its `from` state.
  - `hide-on-scroll`: hides on scroll down and shows again on scroll up, such as a floating button or a bar over long content.
  - `show-on-scroll`: appears once the content has scrolled `at` points, such as a back-to-top button.
  - `sticky`: pins to the top edge when it reaches it, such as filter chips above a list.
  - `parallax`: a background layer that moves at `rate` (0 to 1) of the scroll speed.
  A floating action button is the library pattern `fab`: list `fab` in the screen entry's `library` and give the behavior, or a flow that starts from it, `"part": "fab"`. Never draw a floating button as a node in the body: the body scrolls, a floating button does not.
  Use one where an app of this kind normally has it, on screens that scroll: a profile or detail header that collapses, a floating button that hides on scroll down. Leave it out where the platform's own structure already does it (a large title) and on screens that do not scroll.
  - `"behaviors": [{ "part": "profile-header", "kind": "collapse-on-scroll", "from": 280, "to": 64 }, { "part": "fab", "kind": "hide-on-scroll" }]`
- A pane: `{ id?, role, w, nav?, body }`. `role` is `sidebar`, `content` or `detail`. `w` is its share of the width: `1/3`, `2/5`, `1/2`, `3/5`, `2/3`. The shares add up to 1.

The regions of a screen are the navigation bar (`lead`, `title`, `trail`), the body, the tab bar, a sheet, an alert, and the panes from leading to trailing. Order is array order: top to bottom in a body, leading to trailing in `h`, nav items and tabs. You say what is in the navigation bar and the tab bar. The device frame decides where they are drawn: on iPhone Duo they sit in the vertical bar on the trailing side.

## Nodes

Every node is `{ "t": type, … }`. Any node may carry `id` (a part id) and `w` (its share of the row inside an `h`: `1/4`, `1/3`, `1/2`, `2/3`, `3/4`, `full`).

A body that holds a `section` or a `list` is one scrolling grouped list: each `section` is a group and each node in it is a row. If it holds a `field`, it is a form. Otherwise the body is a scrolling column.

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
| `row` | `title`, `sub?`, `lead?`, `trail?`, `value?`, `act?`, `selected?`, `swipe?` | `lead`: `check` (an empty circle), `checked`, `ring`, `dot`, `icon:<name>`, `none`. `trail`: `chevron`, `check`, `badge:<text>`, `button:<label>`, `none`. `act`: the id of the lead or trail control when it is tapped apart from the row. `selected`: true on the row whose detail the next pane shows. `swipe`: the labels of its swipe actions |
| `button` | `label`, `kind?`, `icon?`, `disabled?` | `kind`: `primary`, `secondary` (default), `plain`, `destructive`. `disabled`: true draws it dimmed |
| `seg` | `items`, `active` | Segmented control, two to four items. `active` counts from 0 |
| `field` | `label`, `value?`, `hint?`, `error?` | `label` is the placeholder, `value` the typed text, `error` the message under the field |
| `toggle` | `label`, `on` | A row with a switch |
| `stepper` | `label`, `value` | A row with minus and plus |
| `picker` | `label`, `value` | A menu picker showing its current value |
| `chips` | `items`, `on?` | Pick several. `on`: indexes of the selected chips, from 0 |
| `week` | `days`, `marks` | Shows one week of history. Seven day letters and seven marks: `done`, `missed`, `skipped`, `today`, `none`, `off` |
| `month` | `title?`, `marks?` | A month grid. Marks are day numbers as strings; prefix `!` for a missed day (`"3"`, `"!4"`) |
| `progress` | `v`, `label?` | `v` from 0 to 1 |
| `ring` | `v`, `label?` | `v` from 0 to 1 |
| `chart` | `kind`, `label?` | `kind`: `bar`, `line`, `heat` |
| `stat` | `label`, `value`, `sub?` | One number with its label |
| `banner` | `text`, `action?` | |
| `empty` | `title`, `text?`, `action?` | The empty state of a list or a screen |
| `image` | `label?`, `ratio?` | A placeholder, `ratio` like `16:9` |
| `divider`, `spacer` | | |
| `custom` | `name`, `label?`, `lines?` | A labeled box for a component the kit does not have. Say what it is in `name` |

Icons: `plus gear chart list check calendar flame bell person more back close search edit trash star ban clock info`. Any other name draws a plain square.

## Rules

1. **Part ids.** Give an `id` to every part a person might comment on or a builder must place: every button (also each of two side by side), each other control, each list, each card, each tab, each sheet, each alert action, and each kind of row (on the first row of that kind). Ids link drawings, comments, work orders and verification, so name them after the thing: `item-row`, `add-item`, `due-picker`. Avoid names such as `row-1`. An app can use an existing accessibility identifier, role or label to identify a control at verification time.
   - One id is one part: one kind of node with one label. The same part keeps its id on every screen, option and state.
   - A part drawn more than once keeps its one id each time: every row of one view whatever it shows, the same button inside each row or card, a control that shows in both panes of a wide state.
   - Two different things never share an id. A button and the alert action that confirms it are two parts (`delete-item`, `confirm-delete`). So are a heading and the list under it, and two buttons with different labels.
2. **Real content.** Use the fixture when one is given. Otherwise write realistic content for this product. Show the state the scenario is about: a wireframe for an overdue item shows an overdue item.
3. **One moment per screen.** If the Then happens after a tap, draw the result and name the trigger in a note. A control that the Then or a required state says is disabled is drawn with `disabled: true`.
4. **The platform's own structure.** Compact width (a phone, a closed foldable): one column, a tab bar for two to five top-level places, a large title on top-level screens, a sheet for creating or editing, a `dialog` before a delete started from a button, `from` that button (a swipe delete needs none). Regular width (an open foldable, a tablet): panes. Follow the rules listed for each state in your input; they come from the device kit.
5. **Wide states.** Two panes unless the state's rules ask for three. The second pane shows what one tap in the first pane would open: the detail of the `selected` row, or the form. On an open foldable prefer `1/2` and `1/2`, so nothing sits across the fold. Keep `tabs` when the app has them. The one exception: the panes show every top-level place at once, so there is nothing left to switch to.
6. **Short labels.** A label must fit the narrowest state it appears on. Tab labels are one word. Button labels are one to three words.
7. **Small.** Nest no deeper than four levels. At most eight nodes at the top level of a body and three sample rows in a list. If a screen needs more, it is two screens.
8. **Only what the catalog has.** Use a node only if the project's catalog lists it. When nothing fits, use `custom`, and expect it to cost more.

## Example

A packing list app. One column, then the same moment on a wide state.

```json
{ "nav": { "title": "Lisbon", "large": true, "trail": [{ "icon": "plus", "label": "Add item", "id": "add-item" }] },
  "tabs": { "items": [{ "label": "Trips", "icon": "list", "id": "tab-trips" }, { "label": "Templates", "icon": "star", "id": "tab-templates" }], "active": 0 },
  "body": [
    { "t": "progress", "id": "packed-progress", "v": 0.4, "label": "4 of 10 packed" },
    { "t": "section", "title": "Clothes", "c": [
      { "t": "row", "id": "item-row", "title": "Rain jacket", "sub": "Carry-on", "lead": "check", "act": "pack-toggle", "swipe": ["Delete"] },
      { "t": "row", "title": "Walking shoes", "sub": "Wear on the plane", "lead": "checked" } ] } ],
  "notes": [{ "part": "pack-toggle", "text": "Tapping the circle marks the item packed." }] }
```
```json
{ "tabs": { "items": [{ "label": "Trips", "icon": "list", "id": "tab-trips" }, { "label": "Templates", "icon": "star", "id": "tab-templates" }], "active": 0 },
  "panes": [
    { "role": "content", "w": "1/2", "nav": { "title": "Lisbon", "large": true, "trail": [{ "icon": "plus", "label": "Add item", "id": "add-item" }] },
      "body": [ { "t": "section", "title": "Clothes", "c": [
        { "t": "row", "id": "item-row", "title": "Rain jacket", "sub": "Carry-on", "lead": "check", "act": "pack-toggle", "selected": true } ] } ] },
    { "role": "detail", "w": "1/2", "nav": { "title": "Rain jacket", "trail": [{ "label": "Edit", "id": "edit-item" }] },
      "body": [ { "t": "section", "c": [
        { "t": "row", "id": "bag-row", "title": "Bag", "value": "Carry-on" },
        { "t": "row", "id": "note-row", "title": "Note", "value": "Check the forecast" } ] } ] } ] }
```
