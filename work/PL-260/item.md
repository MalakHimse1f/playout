# PL-260: Slice labels share one wording helper

Enhancement
Category: Enhancements
Parent: PL-136
Serves: Better tools
Changes: flow slice wording

## Desired behavior

Found by the PL-136 review (2026-12-05). Since PL-136 the slice number comes from `sliceNumber` everywhere, but many labels still build "Slice N" inline (`viewLabel`, the hints in `bar/tools.js`, `backlog/list.js`, `branches.js`) instead of going through `sliceWords`. The wording then can drift apart, for example when no number is known.

```gherkin
Scenario: Labels without a known number
  Given the slice number is not known yet
  When any slice label is drawn
  Then it uses the wording sliceWords gives
```

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: One helper words every slice label
  Given the code under src/web
  When a test looks for slice labels built from a number
  Then each one goes through sliceWords
```
