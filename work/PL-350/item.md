# PL-350: A field can still put the person's older words back over a later outside change

Bug
Category: Moderate bugs
Parent: PL-163
Serves: Better tools
Changes: flow typed words on refresh

## Current behavior

Found by the PL-163 run and review (2026-12-06). Since PL-163 `keepWords` in `src/web/js/live.js` gives a field typed in since it was drawn its words back on a repaint. Some cases still put older words over a newer outside change: a field saved by a path that does not redraw it and then changed elsewhere; a saved value the server trims, so the rebuilt field looks different and gets the old words back; and a focused field that was only clicked into, never typed in, which gets its old value back over an outside change (this one predates PL-163).

## Desired behavior

Once a field's words are saved, or if it was never typed in, an outside change to it shows as it is.

## Definition of done

```gherkin
Scenario: Server trims a saved value
  Given the person saved "Habit log " in a field and the server stored "Habit log"
  When another viewer changes it to "Habits"
  Then the field shows Habits and nothing is waiting to be saved
```
