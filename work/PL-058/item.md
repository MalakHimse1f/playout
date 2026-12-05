# PL-058: Decide shows and answers a backlog item's decision files

Enhancement

## Source

Final judge panel on PL-050 (Opus high and GPT-6.2 sol), 2026-12-04. PL-050 had no UI change, so it left this out.

## Desired behavior

docs/REPOSITORY-FORMAT.md section 8 says a question born in a backlog item lives only in its `D-NN` file, and Playout's Decide step shows it by link and writes it through the same Mac API, with no second writable copy. Today nothing in the desktop app reads a feature's link or an item's decision files, and decision-level links (`authority: "backlog"` or `"record"`) are not read at all, so a person can answer the same question in the feature while the `D-NN` file stays Open. Decide should show a linked item's decisions, answer them through the decision file with its revision, show outside edits and conflicts, and report a conflict when both copies are writable. PL-052 (Decide on a phone) should use the same behavior.
