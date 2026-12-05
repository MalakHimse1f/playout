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
| [PL-020](work/PL-020/) | Explain which Layout poses the feature ships | UI refactor | In progress |
| [PL-021](work/PL-021/) | Keep internal part identifiers out of default Layout rows | UI refactor | In progress |
| [PL-022](work/PL-022/) | Mark the Playbook section when a save is blocked | Enhancement | Open |
| [PL-023](work/PL-023/) | Walk through built scenarios for sign-off | Enhancement | Open |
| [PL-024](work/PL-024/) | Start the next slice after sign-off | Enhancement | Open |
| [PL-025](work/PL-025/) | Show what each Decide option reuses or changes | Enhancement | Open |
| [PL-026](work/PL-026/) | Compare alternative arrangements in Layout | Enhancement | Open |
| [PL-027](work/PL-027/) | Offer deeper estimates based on repository evidence | Enhancement | Open |
| [PL-028](work/PL-028/) | Fill in Outcomes from tracker and source-control evidence | Enhancement | Open |
| [PL-029](work/PL-029/) | Decide how build checks apply to multiple code folders | Enhancement | Open |
| [PL-030](work/PL-030/) | Decide where multi-folder profile exports belong | Enhancement | Open |
| [PL-031](work/PL-031/) | Decide how to handle wrong-line reports whose line moved | Enhancement | Open |
| [PL-032](work/PL-032/) | Apply the humanizer rules to agent-generated text | Enhancement | Open |
| [PL-033](work/PL-033/) | Decide how outside submissions reach another machine | Enhancement | Open |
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
| [PL-047](work/PL-047/) | Build in an isolated work tree and offer a safe merge back | Enhancement | Open |
| [PL-049](work/PL-049/) | Agree one repository format shared with ShapeShiftr2 | Enhancement | In progress |
| [PL-052](work/PL-052/) | Decide on a phone | UI refactor | Open |
| [PL-053](work/PL-053/) | Layout on a phone | UI refactor | Open |
| [PL-055](work/PL-055/) | Use Playout from an iPhone at home, away and offline | Enhancement | Open |
| [PL-057](work/PL-057/) | A refused save or the version move can still lose an edit | Bug | Open |
| [PL-058](work/PL-058/) | Decide shows and answers a backlog item's decision files | Enhancement | Open |
| [PL-059](work/PL-059/) | Broken files stay writable | Bug | Open |
| [PL-060](work/PL-060/) | Outside edits can wait past two seconds on the desktop | Bug | Open |
| [PL-061](work/PL-061/) | Machine paths and small format leftovers | Bug | Open |
| [PL-062](work/PL-062/) | A decision note with an em dash is saved instead of refused | Bug | Open |
| [PL-063](work/PL-063/) | A settled question still offers Undo in the outside agent section | Bug | Open |
| [PL-064](work/PL-064/) | Review redraws pictures without rewriting the exported orders | Bug | Open |
| [PL-065](work/PL-065/) | Web features can still see platform names from profiles and team kits | Bug | Open |
| [PL-066](work/PL-066/) | Research stays grounded in a kit after facts narrows the targets | Bug | Open |
| [PL-067](work/PL-067/) | Layout page heading slips past the left edge when panned fully right | Bug | Open |
| [PL-068](work/PL-068/) | Wide device column head looks uneven once panned | Bug | Open |
| [PL-069](work/PL-069/) | Layout inspector squeezes the canvas at phone width | Bug | Open |
| [PL-070](work/PL-070/) | Comment pin bubbles can be hidden under the next page's frames | Bug | Open |
| [PL-071](work/PL-071/) | Decide toasts and live notes overlap on a phone | Bug | Open |
| [PL-072](work/PL-072/) | Toasts cover the Ask sheet on a phone | Bug | Open |
| [PL-073](work/PL-073/) | A second holding gap can be released past | Bug | Open |
| [PL-074](work/PL-074/) | Review allowance test fails now and then under full-suite load | Bug | Open |
| [PL-075](work/PL-075/) | Phone detail sheet footer covers its last section | Bug | Open |
| [PL-076](work/PL-076/) | Gap child mixes live engineering context into its pinned parent context | Bug | Open |
| [PL-077](work/PL-077/) | Serving the habit-tracker sample says it is not a Playout project | Bug | Open |
| [PL-078](work/PL-078/) | HTTP tests fail when another Playout server is running | Bug | Open |
