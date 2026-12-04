# PL-028: Fill in Outcomes from tracker and source-control evidence

Enhancement

## Desired behavior

Decision needed: Which tracker and source-control sources should Playout support first for these measures?

```gherkin
Scenario: Read delivery outcomes
  Given a shipped slice has matching records in the chosen sources
  When the user opens Outcomes
  Then review wait, merged-slice spend and bug causes appear when supported by evidence
```

## Desired user experience and UI

Outcomes displays the measures alongside the existing slice information. Each measure stays visibly unavailable until there is evidence for it.

## Definition of done

```gherkin
Scenario: Check reported measures,a slice has review, merge and linked bug evidence in the chosen sources,the user checks Outcomes,review wait, merged spend and bug causes agree with the source records
  Given undefined
  When undefined
  Then undefined
```
