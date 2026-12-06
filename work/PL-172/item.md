# PL-172: Decisions added later can't be linked to backlog questions

Bug
Category: Serious bugs
Parent: PL-109
Serves: Better tools
Changes: Decide/question link chooser

## Current behavior

Since PL-109 drafted decisions can be linked to a D-NN question automatically or by hand, but decisions added later through capabilities can't be linked because `decisionLinks` doesn't read them. Unlinking a decision whose file Playout answers (authority record) leaves that file marked as Playout's read-only view with no link to it. A close but not identical title is never linked automatically, so some real duplicates are missed. The link chooser's keyboard focus and arrow keys were checked only by a source test, not in a browser. Found by the PL-109 run and review, 2026-12-05.

## Desired behavior

Every feature decision can be linked, an unlinked record-authority file stops claiming to be Playout's view, and the chooser's keyboard use is tested in a browser.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): the record keeps one list of a feature's decisions, `featureDecisions` (drafted ones, then `extra.decisions`), and every reader of a decision's link goes through it: `decisionLinks`, the linked items, Decide's wait mark, the view writer and its letters, linking by hand and the automatic linking. Automatic linking keeps PL-109's rules, so it links a decision added later only when it is not chosen yet; a capability from Ask arrives chosen, so it is linked by hand.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a decision the feature chose already, a capability included, links with authority `record` instead of being refused: Playout keeps its answer, the D-NN gets an `Authority: record` line above its Status line and becomes the read-only view of that answer, and the link maps each file letter to the option of the same name, or to null for a letter that names none, so no letter ever changes its meaning. A decision not chosen yet still links with authority `backlog`. This replaces PL-109's refusal of a chosen decision.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): unlinking a decision whose D-NN Playout answers gives the file back to its item: the `Authority: record` line goes, the file is Open again with its question, options and other lines as they were, and an item that moved on to its waiting status is Needs decision again. The feature keeps its own answer. A file another decision also links is left as it is (the conflict shows where it is). Decide shows a record link as "Linked to <ID> D-NN" with Open and Unlink.

Decided 2026-12-06 by the orchestrator for Lane (Lane may change it): a close but not identical title is suggested, never linked on its own. The chooser lists that file first, picks it and tags it "Similar title", with a line asking the person to check it is the same question. Close means at least two words in common and at least two thirds of the shorter title's words, ignoring case, punctuation, words under three letters and a plural "s"; a tie suggests nothing.

## Definition of done

```gherkin
Scenario: Link a capability decision
  Given a decision added through a capability
  When the person links it to an Open D-NN question
  Then the decision is linked to that file
```
