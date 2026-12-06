# PL-235: Refactor board loose ends: unreadable captions at Fit, unexplained blank cells, raw research file and lost old findings

Bug
Category: UI/UX
Parent: PL-212
Serves: Better tools
Changes: Refactor board/cells

## Current behavior

Found in the PL-212 review (2026-12-05):

- At Fit, screen captions and source names render at about 7px; only findings, step names and row names are readable.
- A blank cell doesn't say why it is empty (the app has no such step, or the screen wasn't captured).
- "Read the research" opens the raw `research.md` file.
- Arrow labels are cut at 40 characters, while the guidance asks for at most 5 words.
- Old boards (PL-197's first shape): "breaks convention" stickies that point only at screens after step 6 are dropped, and hand-written `text` cards are dropped.
- Nothing in code checks that the examples are direct competitors; only the guidance asks for it.

## Desired behavior

Every text on the board is readable at Fit or hidden until zoomed, a blank cell says why it is empty, the research opens as a readable page, arrow labels follow the same limit as the guidance, old boards keep their findings and text cards, and an example from an unrelated product is flagged.

## Definition of done

```gherkin
Scenario: Readable at Fit
  Given a board with three apps and six steps
  When I open it at Fit
  Then no visible text is smaller than 11px
  And captions too small to read are hidden until I zoom in

Scenario: Blank cell explains itself
  Given an app has no screen for the "Connect bank" step
  When I look at that cell
  Then it says "No such step" or "Not captured"

Scenario: Research opens readable
  Given a finished refactor run
  When I select Read the research
  Then the research opens as a formatted page inside Playout

Scenario: Old board keeps its findings
  Given an old board whose "breaks convention" sticky points at the person's screen 8
  When Playout reads it
  Then the finding appears on the board

Scenario: Arrow labels follow the guidance
  Given an arrow label of nine words
  When the board is drawn
  Then the label shows at most five words and the rest on hover
```
