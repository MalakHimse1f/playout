# PL-021: Keep internal part identifiers out of default Layout rows

UI refactor

## Intent

Keep the part’s readable name and its existing selection and highlighting. Remove the internal part ID and kind from the default inspector row.

## Definition of done

```gherkin
Scenario: Inspect a part
  Given a selected frame has named parts with internal IDs and kinds
  When the user reads or selects a part in the inspector
  Then the default row shows a readable name without the internal ID and kind, and selection highlights the right part
```
