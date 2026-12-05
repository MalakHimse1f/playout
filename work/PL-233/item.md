# PL-233: Reorder the backlog by hand, and sort, filter and group it

Enhancement
Category: New features
Blocks: PL-232
Serves: Better tools
Changes: Project page/backlog toolbar

## Desired behavior

Lane, 2026-12-05: "I'd like the Playout backlog (the actual product, not the one dictating the order in which we build it) to allow the user to ask the agent to reorder the backlog in ANY manner, and support a method of creating rules the agent reads when adding items to it. The user should also be able to reorder it manually. The user should also have UI to sort, filter and group the backlog."

This item is the manual half. PL-232 is the agent half and uses the order write this item adds.

Today the project page's Backlog section (`src/web/js/views/project-backlog.js`) only shows rows, and the API has no way to change order. Row order is priority (docs/REPOSITORY-FORMAT.md section 2: "A client changes order only when the person reorders").

- Order: a person drags a row, or moves it with the keyboard or with move buttons. Each move is one write: a new `POST /api/projects/:p/backlog/order[?repo=label]` with `{ base, order: [IDs] }` (documented in docs/BACKLOG-API.md). It moves whole row lines only and keeps every other byte. It is refused with 409 `stale` when the file changed since `base` or the IDs are not exactly the table's, and with the usual reasons when the backlog is read only. The saved order is the shared order every client and agent sees.
- View: sort (saved order, ID, title, type, area, status, each either way), filter (type, area, status, and text over ID, title and summary) and group (none, type, area, status). A view never writes. While a view is on, moves are off. "Save this order" writes what is shown, groups in shown order, and is offered only when no filter hides a row.
- The view is remembered per person and project on this device (as the Backlog step remembers its grouping), never in the repository. The sort, filter and group logic lives in `src/core/` so the phone app (PL-055) can use the same rules.
- Not here: opening a row (PL-206), changing a status and live folder changes (PL-158), touch sizes of `.btn.sm` elsewhere (PL-176).

```gherkin
Scenario: Move an item up by hand
  Given the backlog shows PL-140 sixth of 40
  When I drag PL-140 above the third row
  Then PL-140 is third in BACKLOG.md and every other line is unchanged
```

## Desired user experience and UI

The Backlog section keeps its heading, card and ID, Item, Status columns, and gains a toolbar above the card: a search field, Type, Area and Status filter menus, Sort and Group menus. Area shows only when the table has an Area column. In the saved order each row has a drag handle on its left and a position number. Focusing a row's handle and pressing Alt+Up or Alt+Down moves it one place; its menu also has Move to top and Move to bottom. A live region says "PL-140 moved to 3 of 40".

While a view is on, the handles hide and a bar says "Showing a view. The saved order is unchanged." with Back to saved order and Save this order. Under 600px the toolbar folds into one Sort and filter button that opens a sheet, and each row gets up and down buttons of at least 44px instead of a handle. A refused move puts the row back and says why. A visitor sees views but no move controls. See wireframe.html.

## Definition of done

```gherkin
Scenario: A drag is the shared order
  Given two windows show the same backlog
  When I drag PL-140 to the top in the first window
  Then the second window shows PL-140 first within two seconds
  And git diff shows only that row line moved

Scenario: Keyboard move
  Given focus is on PL-140's handle in third place
  When I press Alt+Down
  Then PL-140 is fourth and the page says "PL-140 moved to 4 of 40"

Scenario: Phone without drag
  Given a 390px wide screen
  When I tap PL-140's up button
  Then PL-140 moves up one place and is saved

Scenario: A view does not change the file
  Given I sort by type and group by area
  When I reload the page
  Then the same view is shown and BACKLOG.md is byte for byte as before

Scenario: Save a view as the order
  Given the backlog is sorted by type with no filter
  When I choose Save this order
  Then BACKLOG.md lists the rows in that order and the view returns to saved order

Scenario: Someone changed the file meanwhile
  Given an agent added a row after the page last read the backlog
  When I drop a row in a new place
  Then the move is refused, the list shows the new file and nothing is overwritten
```
