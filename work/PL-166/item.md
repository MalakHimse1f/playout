# PL-166: Two features linking one backlog question both count it as answered

Bug
Category: Serious bugs
Parent: PL-106
Serves: Better tools
Changes: flow backlog question links

## Current behavior

Since PL-106 a feature decision linked to an answered D-NN file with authority backlog counts as answered, but each record weighs only its own links (`src/server/store.js` ~701). When two features link the same D-NN, the D-NN card shows the "linked from more than one decision" conflict, yet both features' Spec gates pass, against the PL-058 rule that such a file answers neither copy. A malformed link (wrong ID or D-NN pattern) leaves the decision open with no message anywhere. The Note in a D-NN answer doesn't reach the spec. Found by the PL-106 run and review, 2026-12-05.

## Desired behavior

A D-NN linked from more than one decision answers none of them and each feature shows why; a malformed link shows a problem; the answer's note reaches the spec.

## Definition of done

```gherkin
Scenario: Same question linked twice
  Given two features link the same answered D-NN with authority backlog
  When either feature's Spec gate is checked
  Then the decision is not answered
  And the feature says the question is linked from more than one decision
```
