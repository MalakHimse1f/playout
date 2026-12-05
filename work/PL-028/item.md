# PL-028: Fill in Outcomes from tracker and source-control evidence

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): GitHub first, read through the gh command already signed in on this Mac: review wait from pull request times, merged slices from merged pull requests (local git merges as the fallback), bug causes from GitHub issues that link the slice. Spend comes from Playout's own run records. Other trackers come later.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a pull request, merge commit or closed issue belongs to a slice when its branch name, title, body or commit message names the feature id (for example `habit-tracker`) as a whole word. Review wait is the most recent matching merged pull request's time from open to merge. Merged spend is the feature's Playout run spend, shown only once a matching pull request or local merge commit proves the slice merged. A bug is a closed issue labeled `bug` or with a cause label; its cause is the label that contains `build-missed`, `spec-gap` or `wrong-decision`, else "Cause not set". The page reads GitHub on each Outcomes load (no cache), and only inside a Git repository.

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
