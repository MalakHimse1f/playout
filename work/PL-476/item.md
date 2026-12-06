# PL-476: Kept change screens serve any later change with the same words and elements, not only the failed job's Try again

Bug
Category: Moderate bugs
Parent: PL-408
Serves: Better tools
Changes: flow concept change

## Current behavior

Found by the PL-408 run and review (2026-12-06). The screens a change keeps after they pass their checks are reused for any later change with the same words and elements on an untouched concept, not only the Try again of the job that failed. The brief is not part of the check. The same request typed days later, or after the brief was edited, silently lands the old screens without asking the agent. The kept screens also survive Stop and a restart.

## Desired behavior

Kept screens are used only for the Try again of the job whose demo rebuild failed, and only while the brief is as it was. Any other request asks the agent for new screens.

## Definition of done

```gherkin
Scenario: Same change typed after the brief was edited
  Given a change whose demo rebuild failed kept its checked screens
  And the owner then edits the brief
  When the owner sends a new change with the same words and elements
  Then the agent is asked for the screens again
  And the kept screens are not used
```
