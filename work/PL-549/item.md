# PL-549: A held item's decision file offers the real alternatives instead of a generic Another answer

Enhancement
Category: Enhancements
Parent: PL-222
Serves: Better tools
Changes: flow backlog write

## Desired behavior

Found by the PL-222 run and review (2026-12-06). A held item's decisions/D-NN.md offers a generic "Another answer" as option B, so the owner has to work out the alternatives alone. It could list the real alternatives the assumption had, with what each changes in the item.

```gherkin
Scenario: The decision file lists the real alternatives
  Given an assumption with two known alternatives to its default
  When the item is written as Needs decision
  Then D-01.md offers the default and both alternatives as options
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: The decision file lists the real alternatives
  Given an assumption with two known alternatives to its default
  When the item is written as Needs decision
  Then D-01.md offers the default and both alternatives as options
```
