# PL-426: A draft refused by Playout's own save says the file changed on disk

Bug
Category: UI/UX
Parent: PL-157
Serves: Better tools
Changes: Settings/draft

## Current behavior

Found by the PL-157 run and review (2026-12-06). When one of Playout's own saves changes the same field the draft edited (for example crew), the refusal says "Changed on disk while you were editing", although it was Playout itself.

## Desired behavior

The message names Playout's own change (for example "Playout just changed Crew") and offers to keep either value.

## Definition of done

```gherkin
Scenario: Crew changed by Playout while editing it
  Given I am editing Crew in a settings draft
  When Playout saves a new crew
  Then the message says Playout changed Crew, not that the file changed on disk
```
