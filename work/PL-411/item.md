# PL-411: Ready-made transaction files and whole settings saves still take their revision at staging time

Bug
Category: Moderate bugs
Parent: PL-153
Serves: Better tools
Changes: flow transaction recovery

## Current behavior

Found by the PL-153 run and review (2026-12-06). Since PL-153 feature logs, records and requests are staged with the revision of the bytes their new text was built from (`readForTransaction`). Files that callers pass ready-made to `commitTransaction`, and whole-file settings saves, still take their staging record at staging time, so an outside edit made between the caller's read and staging can be written over.

## Desired behavior

Every staged file carries the revision of the bytes its new text was built from.

## Definition of done

```gherkin
Scenario: Outside edit before a settings save is staged
  Given the owner's settings save was built from local.json as it was
  And local.json changes outside before the save is staged
  When the save is applied
  Then it is refused and the outside change stays
```
