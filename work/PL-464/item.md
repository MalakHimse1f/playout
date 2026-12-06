# PL-464: The repository format says a change, an Undo and Make a demo never run together on a concept

Enhancement
Category: Enhancements
Parent: PL-397
Serves: Better tools
Changes: flow repository format

## Desired behavior

Found by the PL-397 review (2026-12-06). The autopilot/ row in docs/REPOSITORY-FORMAT.md section 5 describes the change, Undo and Make a demo swaps but not that they never overlap. It says that while one of them runs on a concept, the others are refused.

```gherkin
Scenario: Reader learns steps do not overlap
  Given docs/REPOSITORY-FORMAT.md section 5
  When a reader reads the autopilot/ row
  Then it says a change, an Undo or Make a demo is refused while another runs on the concept
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Format row names the rule
  Given the autopilot/ row in docs/REPOSITORY-FORMAT.md section 5
  When it is read
  Then it says that while a change, an Undo or Make a demo runs on a concept, the others are refused
```
