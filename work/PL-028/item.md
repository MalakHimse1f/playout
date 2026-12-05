# PL-028: Fill in Outcomes from tracker and source-control evidence

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): GitHub first, read through the gh command already signed in on this Mac: review wait from pull request times, merged slices from merged pull requests (local git merges as the fallback), bug causes from GitHub issues that link the slice. Spend comes from Playout's own run records. Other trackers come later.

The question was: Which tracker and source-control sources should Playout support first for these measures?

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
Scenario: Check reported measures
  Given a slice has review, merge and linked bug evidence in the chosen sources
  When the user checks Outcomes
  Then review wait, merged spend and bug causes agree with the source records
```
