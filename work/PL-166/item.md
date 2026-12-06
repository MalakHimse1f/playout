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

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): who links each D-NN is one project-wide view (`projectDecisionLinks` in `src/server/store.js`, every feature's record.json as saved, with the record being read in place of its saved copy). The Spec gate and Decide (through the choices a read derives), the D-NN card, linking by hand, drafted links and the generated views all weigh it, so they never disagree. A record that has a shape problem still counts as linking the file, so a broken copy never lets the other one pass silently.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): each feature shows why on its linked decision in Decide, which already reads the D-NN card's conflict ("Linked to SS-040 D-01. Conflict: it is linked from ... and ..., so more than one copy can be written."). The Spec gate keeps its plain line ("... is not decided") and gets no new reason text: Decide is where the link is fixed.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): a malformed link (no item ID or D-NN), a D-NN its item lacks, or an item that cannot be read shows "Linked to ... Problem: ... This decision stays open until the link is fixed or removed." on that decision in Decide, with Unlink. One rule (`backlogLinkProblem` in `src/core/record.js`) says it; the server reads no file for a link it refuses.

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): the answer's `Note:` travels with the derived choice (`choices[id].note`), so the spec shows it as "Note with the choice". Like the choice, it is never saved in record.json and is still changed only in the file.

## Definition of done

```gherkin
Scenario: Same question linked twice
  Given two features link the same answered D-NN with authority backlog
  When either feature's Spec gate is checked
  Then the decision is not answered
  And the feature says the question is linked from more than one decision
```
