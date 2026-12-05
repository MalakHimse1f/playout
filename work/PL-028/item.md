# PL-028: Fill in Outcomes from tracker and source-control evidence

Enhancement

## Desired behavior

Decided 2026-12-04 by the orchestrator for Lane (overnight run; Lane may change it): GitHub first, read through the gh command already signed in on this Mac: review wait from pull request times, merged slices from merged pull requests (local git merges as the fallback), bug causes from GitHub issues that link the slice. Spend comes from Playout's own run records. Other trackers come later.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): Playout keeps each commit its builds make on the record (`buildCommits`: short SHA, branch, time). A merged pull request belongs to the slice when it holds one of this round's build commits; failing that, when its branch name, title or body names the feature id (for example `habit-tracker`) as a whole word. A local merge commit or closed issue belongs to the slice when it names the feature id. Only records dated after the current round started count (`pastSlices.at(-1).started.at`): pull requests and merge commits by merge time, issues by opening time, spend by run time. Review wait is the chosen pull request's time from open to merge. Merged spend is this round's Playout run spend, shown only once a matching pull request or merge commit shows the slice merged. A bug is a closed issue labeled `bug` or with a cause label; its cause is the label that contains `build-missed`, `spec-gap` or `wrong-decision`, else "Cause not set", and the project table counts each issue once. git and gh run only in the project's first code folder that is the top of its own Git repository; folderless projects and folders that are not a repository top show every measure as unavailable with the reason. "Not signed in" is read from the `gh pr list` error. The latest 200 pull requests and closed issues are read on each Outcomes load (no cache), and the notes say when that limit was reached.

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
