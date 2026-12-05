# Playout backlog

Open work on the Playout web app.

## How this works

- Each row links to an item folder. Give the folder path to the agent as its brief.
- A Bug has current behavior, desired behavior and a definition of done. An Enhancement has desired behavior, the user experience and a definition of done, plus a wireframe for UI changes. A UI refactor has intent, a definition of done, a current screenshot page and a wireframe. Keep only the files the item type calls for.
- Write short, observable Gherkin scenarios. Wireframes are standalone grayscale still frames with a label per state. Use existing screenshots for current UI. If none are available, put “Screenshots needed” at the top of the page. Write “No UI change” for an enhancement without a wireframe.
- Status is one of Open, In progress, Needs decision. Start a Needs decision item with the product question. After it is answered, record the decision and move the item to Open.
- Give each new item the next unused ID. File unrelated problems as new rows and folders. Run `node work/check.mjs` after editing the backlog.
- A panel judges finished work against the item’s definition of done. After it passes, delete the row and folder. Git keeps the history.

## Items

| ID | Title | Type | Status |
| --- | --- | --- | --- |
| [PL-001](work/PL-001/) | Facts retry can rerun discovery or leave stale exports | Bug | Open |
| [PL-002](work/PL-002/) | Backlog hides drafts when someone else settles a question | Bug | Open |
| [PL-003](work/PL-003/) | Settled product answers are missing from builder handoffs | Bug | Open |
| [PL-004](work/PL-004/) | Copy draft gives no feedback when clipboard access is blocked | Bug | Open |
| [PL-005](work/PL-005/) | Standalone walkthrough can hide copy results and share controls | Bug | Open |
| [PL-006](work/PL-006/) | Work orders can link to drawings that failed to export | Bug | Open |
| [PL-007](work/PL-007/) | Web-only features can claim SwiftUI components by default | Bug | Open |
| [PL-008](work/PL-008/) | Work orders can use implementation instructions as done criteria | Bug | Open |
| [PL-009](work/PL-009/) | Copy waits for every drawing after a Layout edit | Bug | Open |
| [PL-010](work/PL-010/) | Layout check can show a pass for stale drawings | Bug | Open |
| [PL-011](work/PL-011/) | Layout check misses a Save button under the device camera | Bug | Open |
| [PL-012](work/PL-012/) | Layout scenario links can select the wrong device | Bug | Open |
| [PL-013](work/PL-013/) | Layout page list can highlight the page above a jump | Bug | Open |
| [PL-014](work/PL-014/) | Layout controls are hard to reach on a narrow viewport | Bug | Open |
| [PL-015](work/PL-015/) | Layout comment prompt covers toolbar controls | Bug | Open |
| [PL-016](work/PL-016/) | Phone-width toasts can cover step actions | Bug | Open |
| [PL-017](work/PL-017/) | Builder engineering stops appear as generic product questions | Bug | Open |
| [PL-018](work/PL-018/) | A different gap can release a held work order | Bug | Open |
| [PL-019](work/PL-019/) | Gap child can lose the parent order’s pinned context | Bug | Open |
| [PL-020](work/PL-020/) | Explain which Layout poses the feature ships | UI refactor | Open |
| [PL-021](work/PL-021/) | Keep internal part identifiers out of default Layout rows | UI refactor | Open |
| [PL-022](work/PL-022/) | Mark the Playbook section when a save is blocked | Enhancement | Open |
| [PL-023](work/PL-023/) | Walk through built scenarios for sign-off | Enhancement | Open |
| [PL-024](work/PL-024/) | Start the next slice after sign-off | Enhancement | Open |
| [PL-025](work/PL-025/) | Show what each Decide option reuses or changes | Enhancement | Open |
| [PL-026](work/PL-026/) | Compare alternative arrangements in Layout | Enhancement | Open |
| [PL-027](work/PL-027/) | Offer deeper estimates based on repository evidence | Enhancement | Open |
| [PL-028](work/PL-028/) | Fill in Outcomes from tracker and source-control evidence | Enhancement | Needs decision |
| [PL-029](work/PL-029/) | Decide how build checks apply to multiple code folders | Enhancement | Needs decision |
| [PL-030](work/PL-030/) | Decide where multi-folder profile exports belong | Enhancement | Needs decision |
| [PL-031](work/PL-031/) | Decide how to handle wrong-line reports whose line moved | Enhancement | Needs decision |
| [PL-032](work/PL-032/) | Apply the humanizer rules to agent-generated text | Enhancement | Needs decision |
| [PL-033](work/PL-033/) | Decide how outside submissions reach another machine | Enhancement | Needs decision |
| [PL-034](work/PL-034/) | Verify parallel builders and stop recovery with real agents | Enhancement | Open |
| [PL-035](work/PL-035/) | Verify a full automatic fix and re-review with real agents | Enhancement | Open |
| [PL-036](work/PL-036/) | Verify copied orders with a real outside agent | Enhancement | Open |
| [PL-037](work/PL-037/) | Verify native runtime evidence for the T3 Code benchmark | Enhancement | Open |
| [PL-038](work/PL-038/) | Verify agent sizing with recorded time and tokens | Enhancement | Open |
| [PL-039](work/PL-039/) | Verify the long Layout information card with a real agent | Enhancement | Open |
| [PL-040](work/PL-040/) | Verify the remaining agent connections with real runs | Enhancement | Open |
| [PL-041](work/PL-041/) | Verify real builders can change the second code folder | Enhancement | Open |
| [PL-042](work/PL-042/) | Verify the full folderless prototype walkthrough on macOS | Enhancement | Open |
| [PL-043](work/PL-043/) | Verify live Layout comments and notes with a real agent | Enhancement | Open |
| [PL-044](work/PL-044/) | Verify a real agent sees a corrected work order | Enhancement | Open |
| [PL-045](work/PL-045/) | Compare editable Layout skills and tools for device-aware UX | Enhancement | Open |
| [PL-046](work/PL-046/) | Guide visual direction for new and early apps | Enhancement | Open |
| [PL-049](work/PL-049/) | Agree one repository format shared with ShapeShiftr2 | Enhancement | In progress |
| [PL-051](work/PL-051/) | Serve every registered project's backlog with safe answers | Enhancement | In progress |
| [PL-052](work/PL-052/) | Decide on a phone | UI refactor | Open |
| [PL-053](work/PL-053/) | Layout on a phone | UI refactor | Open |
| [PL-054](work/PL-054/) | Start builds on the Mac from a phone | Enhancement | In progress |
| [PL-055](work/PL-055/) | Use Playout from an iPhone at home, away and offline | Enhancement | Open |
| [PL-057](work/PL-057/) | A refused save or the version move can still lose an edit | Bug | Open |
| [PL-058](work/PL-058/) | Decide shows and answers a backlog item's decision files | Enhancement | Open |
| [PL-059](work/PL-059/) | Broken files stay writable | Bug | Open |
| [PL-060](work/PL-060/) | Outside edits can wait past two seconds on the desktop | Bug | Open |
| [PL-061](work/PL-061/) | Machine paths and small format leftovers | Bug | Open |
| [PL-062](work/PL-062/) | A decision note with an em dash is saved instead of refused | Bug | | Open |
