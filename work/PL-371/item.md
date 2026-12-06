# PL-371: A longer Agent activity label folds the step tabs into the picker at 1440 px

Bug
Category: UI/UX
Parent: PL-170
Serves: Better tools
Changes: All screens/step tabs

## Current behavior

Found by the PL-170 run and review (2026-12-06). At 1440 px, a longer Agent activity label ("Waiting for people 0s") collapses the step tabs into the picker, so the tab row changes with the label's length.

## Desired behavior

The step tabs stay as tabs at 1440 px whatever the Agent activity label says; the label truncates or wraps instead.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): on the workspace bar the activity control's title takes only the room the step tabs leave and is cut with an ellipsis, its full words kept in the control's screen-reader name and hover title. With under 40px left, the title and time give way to the spinner. Where the tabs are in their picker even with no title (a narrow bar or long names), the title keeps its old cap beside the picker.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the activity title is cut only after a whole word, with an ellipsis ("Waiting… 12s" at 1440 px, not "Waiting f… 12s"), beside the tabs and at the bar's cap beside the picker alike; with no room for its first word the title and time give way to the spinner, its full words still in the control's screen-reader name and hover title.

## Definition of done

```gherkin
Scenario: Long activity label at 1440 px
  Given Agent activity says Waiting for people 12s
  When I view a feature at 1440 px wide
  Then the step tabs are shown as tabs, not folded into the picker
```
