# PL-167: Some own-words fields still lack the path warning or trim

Bug
Category: Moderate bugs
Parent: PL-114
Serves: Better tools
Changes: All screens/own-words fields

## Current behavior

Since PL-114 briefs, own answers, notes, comments, replies and spec notes warn about full or ~/ Mac paths and keep the words as typed, but: the agent-question box (`ask.js`), verdict and report reasons, handoff and engineering-stop reasons, the engineering product question, the capability "Then" field and the setup and kit "said" fields have no warning; kit comments (`kit-threads.js`, `kit-review.js`) warn but still trim when sent; the browser's `machinePathsIn` uses only the fixed root list while the server also counts root folders that exist on this Mac; and a lowercase folder after a space (`/Users/lane/my projects`) is cut short. Found by the PL-114 run and review, 2026-12-05.

## Desired behavior

Every field where a person writes in their own words warns about machine paths and saves the words exactly as written.

## Definition of done

```gherkin
Scenario: Warn in a verdict reason
  Given a person types ~/Documents/app into a verdict reason
  When they look at the field
  Then a warning names the path and their words are kept as written
```
