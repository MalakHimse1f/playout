# PL-006: Work orders can link to drawings that failed to export

Bug

## Current behavior

Exported orders and builder handoffs can point to Before or After drawings whose renders did not produce files.

## Desired behavior

Only link to available drawings from the current export and identify drawings whose renders failed.

## Definition of done

```gherkin
Scenario: One render fails
  Given an order uses Before and After drawings and one render fails
  When Playout exports the order and gives it to a builder
  Then the available drawing opens and the other is identified as missing in both handoffs

Scenario: Successful retry
  Given a drawing is missing because its render failed
  When export successfully renders the current drawing
  Then the exported order and the builder handoff point to the available drawing
```
