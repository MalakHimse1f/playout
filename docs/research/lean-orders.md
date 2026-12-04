# Lean work orders: before and after, same record

Measured 2026-12-03 on one record: the habit tracker demo (11 work orders, slice 1, released). "Before" is Playout at `2119928`; "after" is the lean order. Both are what Playout hands the build agent (`forAgent`). Characters are counted, and tokens estimated at four characters each.

| | Before | After |
|---|---|---|
| All 11 orders | 59,526 characters (about 14,900 tokens) | 17,390 characters (about 4,350 tokens) |
| Lines repeated in at least half the orders | 59% | 19% |
| The delete-habit order | 5,987 characters | 1,709 characters |
| Build prompt, one order (order, drawings list, rules, guidance) | 57,741 characters | 37,654 characters |
| Build prompt, all 11 orders | 120,360 characters | 62,512 characters |

The order read on its own, exported to a repository, is a little longer than the build agent's copy (2,505 characters for delete-habit). It also carries the project rules, the drawing file names and how to report a bad line. In a Playout build those come once, in the prompt.

## What left the order

- Who confirmed what, estimates, ready checks, why options were set aside, "waits for" lines, file lists and "a change outside this list is scope drift". All of these stay in Playout for scheduling and for people.
- Conventions that are platform practice (`assumed`) or read from the repository (`read`). Only rules the project stated are printed, once, under "Project rules".
- Components nobody chose. A component is printed only when the repository has it, an agent drew it from the component library, or the team kit sets it.
- "A test proves that ..." in "Done when". The line now says what a person can see.
- States that do not apply, and options the chosen one builds on from "Do not build".

## What is unproved

- That lean orders build as well or better. The owner chose not to run the A/B build for this round. The roadmap's acceptance test (the same record built from both, more than once each) has not been run.
- A planner can still write a "how" line, and Playout prints what the planner wrote. Example: the last "Done when" line below names a file to delete. The planning guidance now says not to, but this record was planned before that change.
- Token counts are estimates from character counts, not a tokenizer.

## The delete-habit order, after (exported, read on its own)

````markdown
---
id: delete-habit
feature: "Habit tracker"
spec_version: 280acab2
---

# Delete a habit after confirming

Build this in Habit tracker, and nothing else.

## Goal

A person removes a habit and its records only after confirming.

## Given, When, Then

Given a person tracking their own habits is editing a habit
When they tap Delete Habit
Then a dialog by the button warns that check-ins are removed too. Confirming removes the habit; tapping outside keeps it

## Screens

Each drawing is `../wires/<screen>__<target>__<state>.png`, beside this folder.

- Edit a habit to do: route `/habits/run`, in iphone/portrait, duo/closed, duo/open-landscape
- Edit a habit to avoid: route `/habits/smoking`, in iphone/portrait, duo/closed, duo/open-landscape
- Confirm deleting a habit: route `/habits/run?confirm=delete`, in iphone/portrait, duo/closed, duo/open-landscape

## Parts

Give each part its id as its accessibility identifier.

- `delete-habit` Delete Habit button
- `delete-dialog` Delete confirmation
- `confirm-delete` Confirm delete action
- `keep-habit` Cancel delete action

## Do not build

- No archive, no undo after deleting, and no swipe to delete on Today.

This list wins over the lines above.

## Done when

- /habits/run and /habits/smoking show a full-width Delete Habit button in the edit sheet.
- /habits/run?confirm=delete shows a system dialog from that button, warning that check-ins are removed too, with Delete Habit.
- The dialog keeps a Cancel role button in code; the system card shows no Cancel, and a tap outside keeps the habit.
- Confirming removes the habit and its records, leaves other habits unchanged, and holds after data is loaded again.
- An unknown route shows /, and the placeholder screen is removed with: rm App/Screens/PlaceholderScreen.swift

## Project rules

- Habits to avoid apply every day and have no frequency setting.
- Every screen says what it shows when it is empty.
- Data stays on the device with no account or server, so loading and offline states do not apply.
- An error state is needed only where a person can enter something invalid.
- No notifications, widgets, charts, accounts, sharing or sync unless the brief asks.

## If a line here is wrong or cannot work

Write a short file in `.playout/reports/` with these lines, then go on with the rest, or stop if the order cannot be built without it:

```
order: delete-habit
spec: 280acab2
line: the line, copied as written
happened: what you found
fix: what it should say, if you know
```
````

## The same order after a person corrected one line from a build report

Only the top changes. The corrected line replaces the old one under "Done when".

````markdown
---
id: delete-habit
feature: "Habit tracker"
spec_version: 2b3c262e
---

# Delete a habit after confirming

Build this in Habit tracker, and nothing else.

## Changed since you last saw it

- "The dialog keeps a Cancel role button in code; the system card shows no Cancel, and a tap outside keeps the habit" now reads "A tap outside the dialog, or its Cancel, keeps the habit." On iPhone the system dialog always shows its own Cancel. The line now says what a person can do.

````

## The delete-habit order, before

````markdown
---
id: delete-habit
title: "Delete a habit after confirming"
feature: "Habit tracker"
slice: 1
kind: scenario
scenario: delete-habit
status: draft
estimate: 0.5
unit: days
can_take: agent
blocked_by: [edit-habit, habit-data, check-in, avoid-check, add-habit, first-run, open-duo, not-today, frequency]
parallel_with: []
touches:
  - "App/Screens/HabitFormScreen.swift"
  - "App/Model/AppData.swift"
  - "App/Routes.swift"
  - "App/Screens/PlaceholderScreen.swift"
  - "Tests/AppDataTests.swift"
screens: [habit-edit, habit-edit-avoid, habit-delete]
parts: [delete-habit, delete-dialog, confirm-delete, keep-habit]
spec_version: 280acab2
---

app read on 2026-12-03. It has no components yet: they are assumed from SwiftUI defaults.

# Delete a habit after confirming

Build this one work order in Habit tracker, and nothing else.

## Goal

A person removes a habit and its records only after confirming.

## Acceptance criteria

Given a person tracking their own habits is editing a habit
When they tap Delete Habit
Then a dialog by the button warns that check-ins are removed too. Confirming removes the habit; tapping outside keeps it

By convention: iOS convention: confirm a destructive button; repository rules: anchored system dialog.

## Screens and parts

- Screen Edit a habit to do (`/habits/run`)
- Screen Edit a habit to avoid (`/habits/smoking`)
- Screen Confirm deleting a habit (`/habits/run?confirm=delete`)
- `delete-habit` Delete Habit button (assumed)
- `delete-dialog` Delete confirmation (assumed)
- `confirm-delete` Confirm delete action (assumed)
- `keep-habit` Cancel delete action (assumed)

## Files

- App/Screens/HabitFormScreen.swift
- App/Model/AppData.swift
- App/Routes.swift
- App/Screens/PlaceholderScreen.swift
- Tests/AppDataTests.swift

A change outside this list is scope drift. Say why in your build report, or stop and ask.

## Waits for

- edit-habit: it must be merged first
- habit-data: both change App/Model/AppData.swift
- check-in: both change App/Model/AppData.swift
- avoid-check: both change App/Model/AppData.swift
- add-habit: both change App/Screens/HabitFormScreen.swift
- first-run: both change App/Routes.swift
- open-duo: both change App/Routes.swift
- not-today: both change App/Routes.swift
- frequency: both change App/Screens/HabitFormScreen.swift

## Conventions to follow

- The app opens on Today, which lists the habits relevant to the current day.
- A check-in made by mistake can be undone from the same row, without a confirmation.
- Editing a habit uses the same fields as adding one, with the current values filled in.
- Save stays disabled until the habit has a name that is not only spaces.
- A person cannot check in for a day that has not happened yet.
- When the date changes, Today shows the new day the next time the person sees it.
- Habits to do and habits to avoid are told apart by words or symbols, never by color alone.
- Text follows the device's text size, and VoiceOver reads each habit's name and check-in state.
- Habits to avoid apply every day and have no frequency setting.
- Every screen says what it shows when it is empty.
- Empty screens use the system empty state with a symbol, title, short description and action.
- A confirmation is a system dialog anchored to the control that opened it. A tap outside cancels.
- Deleting starts with a swipe on a row or a destructive button, then asks for confirmation.
- Add is a plus button at the top trailing side of the navigation bar and opens a sheet.
- A sheet with unsaved input cannot be swiped away.
- Check-ins and other dates are handled as calendar days, measured against the app's current day.
- No week rule is set yet. The first day of the week follows the device's calendar settings.
- The app uses platform default components, fonts and colors, with SF Symbols for icons.
- Layouts adapt by size class and available width, never by device name.
- Folding or unfolding keeps the open sheet, its draft and the selected tab or row.
- On open Duo, no control spans both panes. The system places sheets, alerts, dialogs and bars.
- Data stays on the device with no account or server, so loading and offline states do not apply.
- An error state is needed only where a person can enter something invalid.
- No notifications, widgets, charts, accounts, sharing or sync unless the brief asks.

## Do not build

- No archive, no undo after deleting, and no swipe to delete on Today.

This list wins over the acceptance criteria and the states above: another work order builds those parts, or they are out of scope.

## Done when

- /habits/run and /habits/smoking show a full-width Delete Habit button in the edit sheet.
- /habits/run?confirm=delete shows a system dialog from that button, warning that check-ins are removed too, with Delete Habit.
- The dialog keeps a Cancel role button in code; the system card shows no Cancel, and a tap outside keeps the habit.
- A test proves confirming removes the habit and its records, leaves other habits unchanged, and holds after data is loaded again.
- An unknown route shows /, and the placeholder screen is removed with: rm App/Screens/PlaceholderScreen.swift

## For engineering to confirm

- Navigation: No navigation exists yet. Expected: one NavigationStack from a Today list, with sheets to add or edit. On open Duo, two panes.
- A person deletes a habit after confirming.
- 12 rules under "Conventions to follow" are general practice, not stated by this project.
- The components marked assumed under "Screens and parts": `delete-habit`, `delete-dialog`, `confirm-delete`, `keep-habit`

## Check

- Place each part id as an accessibility identifier: `delete-habit`, `delete-dialog`, `confirm-delete`, `keep-habit`
- Route `/habits/run` is captured in iphone/portrait, duo/closed, duo/open-landscape
- Route `/habits/smoking` is captured in iphone/portrait, duo/closed, duo/open-landscape
- Route `/habits/run?confirm=delete` is captured in iphone/portrait, duo/closed, duo/open-landscape
````
