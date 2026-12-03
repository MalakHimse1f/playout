# Building in this project

## Stack
SwiftUI, Swift 6.0 language mode, main-actor isolation by default, Swift Testing.
iPhone only, deployment target iOS 27.1. Xcode 27.2, XcodeGen (`project.yml`; the `.xcodeproj` is
generated, never edited or committed). Warnings are errors. No third-party packages.
Rename a copy only through `APP_NAME` and `APP_BUNDLE_ID` at the top of `project.yml`.

## Layout
- `App/MainApp.swift`, `App/Launch.swift`, `App/Store.swift`: the shell. Rarely changed.
- `App/Routes.swift`: `RootView` (route to screen) and `AppData.demo(for:)` (fixture).
- `App/Model/`: domain value types and plain functions. No `import SwiftUI`.
- `App/Screens/`: one file per screen. `App/Views/`: only views that two screens use.
- `App/Resources/fixture.json`: demo data. `Tests/`: one test file per model file.
New files are picked up by the scripts; nothing to register.

## Data
- Storage is one `Codable` value, `AppData`, written as JSON to Application Support on every
  change (`Store`). Chosen over SwiftData: plain testable structs, and the fixture is the same
  format. Do not add another store.
- Views read `store.data`. They change it only with `store.update { $0.doSomething(...) }`, where
  `doSomething` is a tested method in `App/Model/`. Passing UI state (a draft, an open sheet) is `@State`.
- A sheet that more than one screen opens is presented once, from the view above those screens,
  with one `@State` for what it shows. Each screen only sets that state. Never copy a sheet's
  presentation and its save logic into two screens.
- Use `store.today`, never `Date()`. Store calendar days as `yyyy-MM-dd` strings; `Launch.day` parses them.
- Once real data exists, new stored properties are optional, or old files no longer decode.

## Naming
Swift API Design Guidelines. `TodayScreen` in `TodayScreen.swift`. The type is the noun (`Habit`),
actions are verbs (`checkIn(_:on:)`). Use the words the wireframes use.

## Wireframe parts
- Every part with an id gets `.accessibilityIdentifier("<part id>")`, the exact id. A repeated row
  kind gets the same id on each row.
- On a container (list, section, card, stack) put `.accessibilityElement(children: .contain)` first,
  or the identifier is copied onto every child.
- Only system components, system text styles and system colors. No custom colors, fonts, shadows or
  decoration: the wireframes are gray and the app uses platform defaults. SF Symbols for icons.
- A button drawn across the row, or as one of two halves: put `.frame(maxWidth: .infinity)` on the
  label inside the `Button`, not on the button after its style.

## Demo mode, routes, fixture
- Launch arguments: `-demo 1 -route "/habits?state=empty" -today 2026-12-03`.
- Demo mode shows `fixture.json` in memory, never reads or writes stored data, and opens on `route`.
- Every wireframe route gets a case in `RootView`. It shows the whole app (tab bar, navigation
  stack, sheet or alert) already at that moment, not a bare screen. A normal launch is `/`.
- Put the wireframe fixture in `fixture.json`, shaped like `AppData`. Moments such as
  `?state=empty` change the data in `AppData.demo(for:)`. Read items with `route.query("state")`.

## iPhone Duo
Adapt by size class and available width, never by device name or screen size constants.

| State | Size class (width, height) | Usable size, pt |
| --- | --- | --- |
| closed | compact, regular | about 382 x 644 (system bar on the right) |
| closed-landscape | compact, compact | about 594 x 432 |
| open-landscape | regular, regular | about 867 x 635 (system bar on the right) |
| open-portrait | regular, regular | about 669 x 835 |

- Two equal panes: `ArrangementView { } secondary: { }` with `.arrangementViewStyle(.split)` (side by
  side in landscape, stacked in portrait). It needs iOS 27.1, the deployment target: no availability
  check and no fallback layout.
- Read the size class in one place, the view that picks the layout, and hand the answer down as a
  plain value (`isWide`). Inside a pane the width is compact again: a list in a pane that reads the
  size class itself acts as on a phone, pushes the detail into its own pane and marks no row as
  selected. With panes, a tap on a row sets the selection and the other pane shows it; nothing is pushed.
- Keep one selection for both layouts. Closed, it is the page open on the stack. Open, it is what
  the second pane shows. Then folding and unfolding both keep it.
- Folding and unfolding changes the size class while the app runs. State that must survive it (an
  open sheet, its draft, the selected tab or row) is `@State` above the view that picks the layout,
  never inside one branch.
- Sidebar and detail: `NavigationSplitView`. By default it hides the sidebar in open-portrait.
- Never lay a control across both panes. A fully open Duo reports no active `.division` reserved
  region, so do not rely on one; use two panes. This rule is about what you lay out in the panes.
  A sheet, an alert or a dialog is placed by the system, which centers it over both panes of a
  fully open Duo: that is expected, so leave it there.
- Where the two panes meet is the system's choice. Its split divides the area the app may use,
  which ends short of the display's edge on the side of the status column, so the divide sits about
  20 pt off the fold. Do not correct it, and write no test about the fold's exact position.
- Let the system place bars and toolbar items.

## Commands (from this folder)
    tools/build.sh
    tools/test.sh
    node tools/screens.mjs screens.json     # see tools/README.md

## Done
`tools/build.sh` passes (no warnings from our code), `tools/test.sh` passes, every route in the work
order has a screenshot in every state, and you looked at each one against its wireframe.

## Keep it simple
- SwiftUI only. No UIKit bridge, no representable, no delegate of your own on a system presentation.
  A sheet with unsaved input: `.interactiveDismissDisabled(hasChanges)`, and the system keeps it open.
- A confirmation: `.confirmationDialog` on the view the wireframe's dialog names in `from`. The system
  anchors the card to that view and chooses its side.
- The card of a confirmation shows no Cancel button. A tap outside it cancels. Keep
  `Button("Cancel", role: .cancel)` in the code.
- `PlaceholderScreen` stands in for routes nothing has built. When your order leaves no route in
  `RootView` that shows it, make an unknown route show `/` and delete the file with this command,
  exactly as written: `rm App/Screens/PlaceholderScreen.swift`. No other `rm` is allowed.
- No new dependency. No protocol, generic or wrapper with one use. No options nobody asked for.
- Small files. Logic in plain functions with tests; views stay thin.
- No comments that restate the code.
