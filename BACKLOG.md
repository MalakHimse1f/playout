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
| [PL-047](work/PL-047/) | Build in an isolated work tree and offer a safe merge back | Enhancement | In progress |
| [PL-049](work/PL-049/) | Agree one repository format shared with ShapeShiftr2 | Enhancement | In progress |
| [PL-052](work/PL-052/) | Decide on a phone | UI refactor | Open |
| [PL-053](work/PL-053/) | Layout on a phone | UI refactor | Open |
| [PL-055](work/PL-055/) | Use Playout from an iPhone at home, away and offline | Enhancement | Open |
| [PL-062](work/PL-062/) | A decision note with an em dash is saved instead of refused | Bug | In progress |
| [PL-063](work/PL-063/) | A settled question still offers Undo in the outside agent section | Bug | In progress |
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
| [PL-074](work/PL-074/) | Timing tests fail now and then under full-suite load | Bug | Open |
| [PL-075](work/PL-075/) | Phone detail sheet footer covers its last section | Bug | Open |
| [PL-076](work/PL-076/) | Gap child mixes live engineering context into its pinned parent context | Bug | Open |
| [PL-077](work/PL-077/) | Serving the habit-tracker sample says it is not a Playout project | Bug | Open |
| [PL-078](work/PL-078/) | HTTP tests fail when another Playout server is running | Bug | Open |
| [PL-079](work/PL-079/) | Some Playbook problems point nowhere in the section | Bug | Open |
| [PL-080](work/PL-080/) | New layout-check problems are matched by message text only | Bug | Open |
| [PL-081](work/PL-081/) | A new slice still carries slice 1 labels and exceptions | Bug | Open |
| [PL-082](work/PL-082/) | A second profile export is refused until the page reloads | Bug | Open |
| [PL-083](work/PL-083/) | Other folders' checks only run when Playout runs them | Bug | Open |
| [PL-084](work/PL-084/) | Some outside reports are never shown | Bug | Open |
| [PL-085](work/PL-085/) | Report and update files are never cleared | Bug | Open |
| [PL-086](work/PL-086/) | Outside agents' orders miss the accepted visual direction | Bug | Open |
| [PL-087](work/PL-087/) | Proposing new directions drops the accepted one without asking | Bug | Open |
| [PL-088](work/PL-088/) | History shows raw names for visual direction runs | Bug | Open |
| [PL-089](work/PL-089/) | Visual direction checks don't match their guidance | Bug | Open |
| [PL-090](work/PL-090/) | Project page progress dots ignore per-feature stages | Bug | Open |
| [PL-091](work/PL-091/) | Concept prototype ignores the accepted visual direction | Bug | Open |
| [PL-092](work/PL-092/) | Build work trees lack ignored files the checks need | Bug | Open |
| [PL-093](work/PL-093/) | Feature work trees and branches are never cleaned up | Bug | Open |
| [PL-094](work/PL-094/) | Merge back includes edits made after the review | Bug | Open |
| [PL-095](work/PL-095/) | A partial multi-repository merge says nothing was merged | Bug | Open |
| [PL-096](work/PL-096/) | Phone backlog builds have no merge back | Bug | Open |
| [PL-097](work/PL-097/) | Reports request 404s when the reports package is not loaded | Bug | Open |
| [PL-098](work/PL-098/) | A refused transaction can be replayed over a newer edit | Bug | Open |
| [PL-099](work/PL-099/) | A refused settings save still writes local folders | Bug | Open |
| [PL-100](work/PL-100/) | A desktop settings save drops outside formatting edits | Bug | Open |
| [PL-101](work/PL-101/) | Read-only checks flag healthy item files | Bug | Open |
| [PL-102](work/PL-102/) | Desktop never shows repository backlog rows or their conflicts | Bug | Open |
| [PL-103](work/PL-103/) | A row folder without item.md stays writable | Bug | Open |
| [PL-104](work/PL-104/) | Record conflict messages use code wording | Bug | Open |
| [PL-105](work/PL-105/) | Open linked backlog questions don't mark Decide as waiting | Bug | Open |
| [PL-106](work/PL-106/) | A decision answered in its backlog file still blocks the Spec gate | Bug | Open |
| [PL-107](work/PL-107/) | Playout never writes the read-only copy of a question it answers | Bug | Open |
| [PL-108](work/PL-108/) | Linked backlog questions lose focus and order on refresh | Bug | Open |
| [PL-109](work/PL-109/) | Nothing links a feature decision to a backlog question | Bug | Open |
| [PL-110](work/PL-110/) | A refresh can drop typing in fields with no draft store | Bug | Open |
| [PL-111](work/PL-111/) | An outside history edit can be counted as Playout's own | Bug | Open |
| [PL-112](work/PL-112/) | The held-change note talks about leaving the field | Bug | Open |
| [PL-113](work/PL-113/) | Machine-path detection misses some paths and flags some commands | Bug | Open |
| [PL-114](work/PL-114/) | Mac path warning covers only the new feature brief | Bug | Open |
