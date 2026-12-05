# PL-217: Show-on-scroll parts can be tapped while nearly invisible, and scroll markers still crowd each other

Bug
Category: UI/UX
Parent: PL-207
Serves: Better tools
Changes: Prototype/show-on-scroll parts

## Current behavior

Since PL-207 (review 2026-12-05): in the prototype's opening still a show-on-scroll part shows at half opacity and can be tapped and focused; between its `at` distance and 24 pt later it is almost transparent but already clickable. With behaviors on both the tab bar and the floating button, the tab bar's marker overlaps the button. The spec uses the stored layout check without checking its key, so a stale check states an old drawn height. Reduced motion does not clear the 0.35 s visibility delay on a hiding part (Chrome hides at once; stricter browsers may not). The byte-identical fixture has no regenerate script; the timeout test can hang instead of failing if the fake breaks; the marker test covers only iPhone portrait.

## Desired behavior

A part is tappable only once it is fully shown; markers never overlap; the spec uses only a current layout check; reduced motion removes the delay; the fixture has a regenerate script; the timeout test has a limit; markers are tested on every device and pose.

## Definition of done

```gherkin
Scenario: Not tappable while appearing
  Given a floating button that shows on scroll at 200 pt
  When I scroll to 210 pt and tap where the button is
  Then nothing happens until the button is fully shown
```
