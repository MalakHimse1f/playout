# PL-397: Make a demo writes the prototype directly and may mix with a concept change

Bug
Category: Moderate bugs
Parent: PL-209
Serves: Better tools
Changes: flow concept change swap

## Current behavior

Found by the PL-209 run and review (2026-12-06). Make a demo writes `app/index.html` directly rather than through the swap that PL-209 made the one way to change a concept, so a demo and a change on the same concept may race and mix (not yet verified).

## Desired behavior

Make a demo goes through the same swap and refuses while a change is in progress, or the other way round.

## Definition of done

```gherkin
Scenario: Demo during a change
  Given a concept change is running
  When the owner presses Make a demo on the same concept
  Then one waits for or refuses the other and the concept is wholly one version
```
