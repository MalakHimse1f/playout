# PL-180: Confirming a fact slides smoothly to the next one

Enhancement

## Desired behavior

Asked by Lane, 2026-12-05 09:30: "choosing an option then 'confirm' animates the user by sliding them to the next choice smoothly."

In Decide, on the facts canvas (the questions answered before any UI is drawn), picking an answer and pressing Confirm moves the person to the next open fact with one smooth slide, instead of the view jumping. The confirmed card settles, then the canvas glides so the next open fact sits where the confirmed one was, and that fact is selected and ready for a pick. Decisions already leave with a short slide (`advance()` in `src/web/js/steps/decide.js`); facts should feel like the same motion family, using Playout's motion tokens (`src/web/css/tokens.css`). With reduced motion the move is instant. The same applies to "Keep" and to confirming an assumed fact, which also go to the next fact.

Decided 2026-12-05 by the orchestrator for Lane (daytime run; Lane may change it): every fact glides with the `glide` motion token (0.8s, the same curve the decision cards use) from where it was to where it is, and the next open fact takes the confirmed card's top edge. When that edge was scrolled above the canvas (a phone, after scrolling down to Confirm), the next fact's top lands 16px below the canvas top instead, so its question is in view. When the canvas cannot scroll that far (the last facts in a short list), the next fact stops where the list ends.

```gherkin
Scenario: Confirm glides to the next open fact
  Given a feature in Decide with three open facts
  When I pick an answer on the first fact and press Confirm
  Then the canvas slides smoothly until the second fact is in view
  And the second fact is selected

Scenario: Reduced motion
  Given the system asks for reduced motion
  When I confirm a fact
  Then the next open fact is shown at once without a slide
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Confirm glides to the next open fact
  Given a feature in Decide with three open facts
  When I pick an answer on the first fact and press Confirm
  Then the canvas slides smoothly until the second fact is in view
  And the second fact is selected

Scenario: Last fact
  Given only one open fact is left
  When I confirm it
  Then Decide shows what comes after the facts as it does today

Scenario: Reduced motion
  Given the system asks for reduced motion
  When I confirm a fact
  Then the next open fact is shown at once without a slide
```
