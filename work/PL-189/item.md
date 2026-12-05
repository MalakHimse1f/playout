# PL-189: Facts canvas entrances use their own fade instead of the motion tokens

Bug
Category: UI/UX
Parent: PL-180
Serves: Better tools
Changes: Decide/facts canvas

## Current behavior

Opening a fact from the side list or choosing "Review the facts" fades the facts canvas in with a hand-written 520ms blur (`src/web/js/steps/decide.js` ~200) instead of the `enter()` helper and the motion tokens in `src/web/css/tokens.css`. Found by the PL-180 run, 2026-12-05.

## Desired behavior

Facts canvas entrances use `enter()` and the shared motion tokens, like the rest of Decide.

## Definition of done

```gherkin
Scenario: Shared entrance
  Given a feature in Decide with open facts
  When I open a fact from the side list
  Then the facts canvas enters with the shared enter motion
```
