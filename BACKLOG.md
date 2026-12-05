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
| [PL-049](work/PL-049/) | Agree one repository format shared with ShapeShiftr2 | Enhancement | In progress |
| [PL-052](work/PL-052/) | Decide on a phone | UI refactor | Open |
| [PL-053](work/PL-053/) | Layout on a phone | UI refactor | Open |
| [PL-055](work/PL-055/) | Use Playout from an iPhone at home, away and offline | Enhancement | Open |
| [PL-099](work/PL-099/) | A refused settings save still writes local folders | Bug | In progress |
| [PL-100](work/PL-100/) | A desktop settings save drops outside formatting edits | Bug | Open |
| [PL-101](work/PL-101/) | Read-only checks flag healthy item files | Bug | In progress |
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
| [PL-115](work/PL-115/) | A failed order rewrite fails the whole review | Bug | Open |
| [PL-116](work/PL-116/) | Out-of-date Ground: pricing runs first and the card still shows done | Bug | Open |
| [PL-117](work/PL-117/) | A facts answer that narrows targets is ignored when the feature names its own | Bug | Open |
| [PL-118](work/PL-118/) | Other-platform wording still reaches web-only features | Bug | Open |
| [PL-119](work/PL-119/) | Phone toasts and notes are half-width and can stack off screen | Bug | Open |
| [PL-120](work/PL-120/) | Pin bubbles can run off the canvas or under headings | Bug | Open |
| [PL-121](work/PL-121/) | Backlog sheet footer buttons are small and wrap on a phone | Bug | Open |
| [PL-122](work/PL-122/) | More tests wait on fixed sleeps for file watchers | Bug | Open |
| [PL-123](work/PL-123/) | Gap children lose their parent reference on an engineering stop | Bug | Open |
| [PL-124](work/PL-124/) | Serving the sample in place rewrites its files | Bug | Open |
| [PL-125](work/PL-125/) | The opencode adapter's port can be taken before opencode starts | Bug | Open |
| [PL-126](work/PL-126/) | Custom checklist definitions can't be seen or edited in Settings | Bug | Open |
| [PL-127](work/PL-127/) | Output mapping squashes the Choose picker for a disallowed source field | Bug | Open |
| [PL-128](work/PL-128/) | Playbook blocking tests read source text instead of using the page | Bug | Open |
| [PL-129](work/PL-129/) | Inserting a list item flags existing layout problems as new | Bug | Open |
| [PL-130](work/PL-130/) | Reloading the profile view drops focus and typed corrections | Bug | Open |
| [PL-131](work/PL-131/) | Skipped-step requests carry into the next slice | Bug | Open |
| [PL-132](work/PL-132/) | Slice 1's playbook slot answers fill slice 2 | Bug | Open |
| [PL-133](work/PL-133/) | Outcomes counts an earlier slice's allowance exception | Bug | Open |
| [PL-134](work/PL-134/) | Measured so far includes earlier slices | Bug | Open |
| [PL-135](work/PL-135/) | Backlog offers Review the build on an unbuilt slice | Bug | Open |
| [PL-136](work/PL-136/) | Some slice tags say slice 1 until their first update | Bug | Open |
| [PL-137](work/PL-137/) | Other agent adapters may not run other folders' checks | Bug | Open |
| [PL-138](work/PL-138/) | Wrong-line reports can't name a visual direction line | Bug | Open |
| [PL-139](work/PL-139/) | A dismissed report with no order disappears from view | Bug | Open |
| [PL-140](work/PL-140/) | Confirm dialogs focus the destructive button | Bug | Open |
| [PL-141](work/PL-141/) | History still shows raw names for many entries | Bug | Open |
| [PL-142](work/PL-142/) | Visual direction checks miss some of the guide's limits | Bug | Open |
| [PL-143](work/PL-143/) | Older projects' .gitignore drops settled reports and taken updates from Git | Bug | Open |
| [PL-144](work/PL-144/) | Updates for no feature never leave the waiting folder | Bug | Open |
| [PL-145](work/PL-145/) | Project page shows features at Scope or Visual as still deciding | Bug | Open |
| [PL-146](work/PL-146/) | Prototype player throws a focus error on load | Bug | Open |
| [PL-147](work/PL-147/) | Visual sample and prototype disagree on dark and accent text | Bug | Open |
| [PL-148](work/PL-148/) | A cloned project's commands run without asking | Bug | Open |
| [PL-149](work/PL-149/) | Checks settings say every command is offered to agents | Bug | Open |
| [PL-150](work/PL-150/) | Other optional packages' requests can 404 when the package is absent | Bug | Open |
| [PL-151](work/PL-151/) | Work tree cleanup misses some cases | Bug | Open |
| [PL-152](work/PL-152/) | After a partial merge, Discard, instructions and retries tell the old story | Bug | Open |
| [PL-153](work/PL-153/) | Transaction recovery can still lose or overwrite edits after a crash | Bug | Open |
| [PL-154](work/PL-154/) | Phone builds can't be seen or merged from the desktop, and finish as Done regardless | Bug | Open |
| [PL-155](work/PL-155/) | Project setup can leave local.json without playout.json | Bug | Open |
