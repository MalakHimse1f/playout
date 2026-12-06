# PL-279: The hand-off panel's line about earlier skips grows each round and shows raw rule ids

Bug
Category: UI/UX
Parent: PL-131
Serves: Better tools
Changes: Hand-off/playbook requests

## Current behavior

Found by the PL-131 review (2026-12-05). The hand-off panel's line about earlier slices' skips adds a sentence for every past slice ("Slice 1 skipped Layout. Slice 2 skipped Layout. …"), always says "runs the step again" even when two steps or a rule were skipped, and shows a skipped rule by its raw id ("set aside <rule>"). No browser test covers the panel.

## Desired behavior

The line names only the slice just before, words several steps or a rule correctly, and names rules as people read them; a browser test covers the panel.

## Definition of done

```gherkin
Scenario: Round 3 after two skips
  Given slices 1 and 2 each skipped Layout
  When I open the hand-off panel in slice 3
  Then one short sentence names slice 2's skip
  And no raw rule id is shown
```
