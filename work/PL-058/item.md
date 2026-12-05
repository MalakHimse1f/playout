# PL-058: Decide shows and answers a backlog item's decision files

Enhancement

## Desired behavior

Source: final judge panel on PL-050 (Opus high and GPT-6.2 sol), 2026-12-04. PL-050 had no UI change, so it left this out.

docs/REPOSITORY-FORMAT.md section 8 says a question born in a backlog item lives only in its `D-NN` file, and Playout's Decide step shows it by link and writes it through the same Mac API, with no second writable copy. Today nothing in the desktop app reads a feature's link or an item's decision files, and decision-level links (`authority: "backlog"` or `"record"`) are not read at all, so a person can answer the same question in the feature while the `D-NN` file stays Open.

Decide shows the decisions of every item the feature links (its own `link`, and the item of each decision-level link), answers them through the decision file with its revision, shows outside edits and conflicts, and reports a conflict when both copies are writable. The server says who answers each file (`authority`, `writable`, `conflict` on each decision of `GET /api/projects/:p/backlog/:id`), so the phone (PL-052) reuses the same behavior later. This item is desktop only.

Decided 2026-12-05 by the orchestrator for Lane (overnight run; Lane may change it): a decision-level link is the record decision's `link: { repo, item, decision, authority }`. A generated read-only `D-NN` view says `Authority: record` on its own line above `## Question`. A conflict is: an authority other than `backlog` or `record`; one `D-NN` linked from more than one decision; authority `record` on a file without that line; that line on a file whose authority is `backlog`; or authority `backlog` while the feature also holds its own choice for that decision. Decide does not block the feature's own choice for a decision whose authority is `backlog` (its later steps need an option); it reports the conflict once both copies were written. Why: the smallest rule that never lets two copies be written silently, and it is one place to change (`decisionAuthority` in `src/core/backlog.js`).

Decided 2026-12-05 by the orchestrator for Lane after review (overnight run; Lane may change it): with authority `backlog` and no choice in the feature yet, both copies are writable but this is not a conflict, as an explicit exception to section 8 (stated in section 14 and docs/BACKLOG-API.md). The feature's own decision card says it is linked to `<ID> D-NN` and answered there, with a button that opens that D-NN card, and choosing there (an option or own words) first asks, saying that choosing there creates a conflict.

```gherkin
Scenario: A linked item's questions are read by link
  Given a feature linked to an item with D-NN files
  When Decide opens
  Then the item's decision files are listed with their state, read from the files and kept nowhere else
```

## Desired user experience and UI

Decide's left pane gets a "Backlog questions" list under the spec: each linked item by ID and title, then its D-NN files, each with a state (Open, Decided, Answered in Playout, Conflict). Choosing one shows the file on the canvas as a card: item and D-NN, title, question, the lettered options with the recommended one tagged, the saved answer if any, and, when it is Open and Playout may write it, a note field (or the own-answer field when the backlog takes own words) and Save answer, with a line saying which file and revision it writes. A note above the question says when the file changed outside Playout, when the answer was refused, when an answer was started on an older version (kept, with "Answer from this version" and "Drop my answer"), when the file is a read-only view of a Playout answer (with "Open it"), and when there is a conflict (read only, with the reason). The right pane shows the file path, its revision and who answers it. Grayscale tokens and Playout's existing Decide styles; see wireframe.html.

## Definition of done

```gherkin
Scenario: Show a linked item's decisions
  Given a feature linked to an item with an Open D-01 and a Decided D-02
  When the person opens Decide
  Then the left pane lists both under the item with their state
  And choosing D-01 shows its question, options and recommendation on the canvas

Scenario: Answer through the decision file
  Given an Open D-01 that Playout may write
  When the person picks an option, adds a note and saves
  Then Playout sends the answer to the Mac API with the revision it showed
  And only D-01's Status line and Answer change, and the card shows the saved answer

Scenario: An outside edit keeps the answer being written
  Given the person has picked an option on D-01
  When an agent changes D-01 before it is saved
  Then the card shows the file as it is now and says it changed outside Playout
  And the picked option and note are kept, and Save waits until the person answers from the new version

Scenario: A refused answer keeps the draft
  Given D-01 was answered first by someone else
  When the person saves an answer from the older revision
  Then nothing is written, the refusal and the saved answer show, and the person's answer is kept

Scenario: Decision-level links say who answers
  Given a feature decision linking D-02 with authority "record" and D-02 marked "Authority: record"
  When the person opens D-02
  Then it is read only, says the answer is written in Playout, and offers to open that decision
  And the API refuses to answer D-02 through its file

Scenario: The feature's own copy points at the file
  Given a feature decision linking D-01 with authority "backlog" and no choice yet
  When the person opens that feature decision
  Then it says it is linked to the item's D-01 and answered there, with a button that opens D-01
  And choosing there first warns that it creates a conflict, and Cancel writes nothing

Scenario: Both copies writable is a conflict
  Given a link with authority "record" on a D-NN file not marked "Authority: record", or authority "backlog" while the feature also chose in its own copy
  When Decide or the API reads it
  Then the decision shows a conflict with its reason, read only, and every answer to it through the file is refused

Scenario: Show evidence
  Given a disposable sample project
  When the flow is verified
  Then the tests pass and screenshots show the list, the card and a conflict in the real app
  And no real project, paid agent run or the demo on port 4747 is used

Scenario: Pass one review and Lane's review
  Given the runner's tests pass
  When one Opus reviewer at high effort checks the finished work once against this item's scenarios, its wireframe, docs/REPOSITORY-FORMAT.md and Lane's decisions
  Then each finding is fixed once or filed as a new backlog item, with no further review rounds
  And Lane reviews it before it is marked done
```
