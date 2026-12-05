# Playout backlog

Open work on the Playout web app.

## How this works

- Each row links to an item folder. Give the folder path to the agent as its brief.
- A Bug has current behavior, desired behavior and a definition of done. An Enhancement has desired behavior, the user experience and a definition of done, plus a wireframe for UI changes. A UI refactor has intent, a definition of done, a current screenshot page and a wireframe. Keep only the files the item type calls for.
- Write short, observable Gherkin scenarios. Wireframes are standalone grayscale still frames with a label per state. Use existing screenshots for current UI. If none are available, put “Screenshots needed” at the top of the page. Write “No UI change” for an enhancement without a wireframe.
- Status is one of Open, In progress, Needs decision. Start a Needs decision item with the product question. After it is answered, record the decision and move the item to Open.
- Order: serious bugs (untrue facts, or the user can't do the task), then UI/UX issues of any severity including UI refactors, moderate bugs (confusing or needs another path), enhancements, new features, minor bugs. Within each, smallest first. Work goes in file order; file a new item at its place in this order.
- Give each new item the next unused ID. File unrelated problems as new rows and folders. Run `node work/check.mjs` after editing the backlog.
- A panel judges finished work against the item’s definition of done. After it passes, delete the row and folder. Git keeps the history.

## Items

| ID | Title | Type | Status |
| --- | --- | --- | --- |
| [PL-149](work/PL-149/) | Checks settings say every command is offered to agents | Bug | Open |
| [PL-133](work/PL-133/) | Outcomes counts an earlier slice's allowance exception | Bug | Open |
| [PL-134](work/PL-134/) | Measured so far includes earlier slices | Bug | Open |
| [PL-135](work/PL-135/) | Backlog offers Review the build on an unbuilt slice | Bug | Open |
| [PL-136](work/PL-136/) | Some slice tags say slice 1 until their first update | Bug | Open |
| [PL-145](work/PL-145/) | Project page shows features at Scope or Visual as still deciding | Bug | Open |
| [PL-129](work/PL-129/) | Inserting a list item flags existing layout problems as new | Bug | Open |
| [PL-130](work/PL-130/) | Reloading the profile view drops focus and typed corrections | Bug | Open |
| [PL-131](work/PL-131/) | Skipped-step requests carry into the next slice | Bug | Open |
| [PL-132](work/PL-132/) | Slice 1's playbook slot answers fill slice 2 | Bug | Open |
| [PL-138](work/PL-138/) | Wrong-line reports can't name a visual direction line | Bug | Open |
| [PL-143](work/PL-143/) | Older projects' .gitignore drops settled reports and taken updates from Git | Bug | Open |
| [PL-147](work/PL-147/) | Visual sample and prototype disagree on dark and accent text | Bug | Open |
| [PL-162](work/PL-162/) | The project page doesn't show a feature waiting on a backlog question | Bug | Open |
| [PL-166](work/PL-166/) | Two features linking one backlog question both count it as answered | Bug | Open |
| [PL-202](work/PL-202/) | Undo for a concept change disappears with its toast | Bug | Open |
| [PL-034](work/PL-034/) | Verify parallel builders and stop recovery with real agents | Enhancement | Open |
| [PL-148](work/PL-148/) | A cloned project's commands run without asking | Bug | Open |
| [PL-151](work/PL-151/) | Work tree cleanup misses some cases | Bug | Open |
| [PL-152](work/PL-152/) | After a partial merge, Discard, instructions and retries tell the old story | Bug | Open |
| [PL-163](work/PL-163/) | Typed words can still be lost on a refresh | Bug | Open |
| [PL-168](work/PL-168/) | A record-authority question file can quietly stay Open | Bug | Open |
| [PL-169](work/PL-169/) | One order file that can't be written stops the whole rebuild | Bug | Open |
| [PL-170](work/PL-170/) | A single decisions run can redo Ground while facts wait for people | Bug | Open |
| [PL-171](work/PL-171/) | The Platforms answer can't be changed from its card | Bug | Open |
| [PL-172](work/PL-172/) | Decisions added later can't be linked to backlog questions | Bug | Open |
| [PL-177](work/PL-177/) | Gap children's pinned parent references don't show outside the stop | Bug | Open |
| [PL-209](work/PL-209/) | A concept change killed mid-swap leaves a mixed concept, and a stray .next/ can be committed | Bug | Open |
| [PL-211](work/PL-211/) | Undo after a change and a Make it work rebuild drops the rebuild; big prototypes may not fit one reply | Bug | Open |
| [PL-153](work/PL-153/) | Transaction recovery can still lose or overwrite edits after a crash | Bug | Open |
| [PL-154](work/PL-154/) | Phone builds can't be seen or merged from the desktop, and finish as Done regardless | Bug | Open |
| [PL-157](work/PL-157/) | Settings transactions and drafts still have rough edges | Bug | Open |
| [PL-206](work/PL-206/) | Backlog items made from a concept can't be opened from the project's Backlog list | Bug | Open |
| [PL-219](work/PL-219/) | Ready check passes when a slice says it has no screen but has wireframes, and when assumptions change the build | Bug | Open |
| [PL-200](work/PL-200/) | Custom autopilot MCP servers and keyed tools are only suggested to the agent, never connected | Bug | Open |
| [PL-208](work/PL-208/) | Autopilot QA: thin research, lost concepts on re-run, wrong default agent and an extra click | Bug | Open |
| [PL-190](work/PL-190/) | The selected concept screen shows a double ring | Bug | Open |
| [PL-191](work/PL-191/) | Standalone feature pages show the feature id in the crumb | Bug | Open |
| [PL-127](work/PL-127/) | Output mapping squashes the Choose picker for a disallowed source field | Bug | Open |
| [PL-140](work/PL-140/) | Confirm dialogs focus the destructive button | Bug | Open |
| [PL-175](work/PL-175/) | A downward pin bubble points away from its pin | Bug | Open |
| [PL-188](work/PL-188/) | A confirmed fact card snaps shut while the rest glides | Bug | Open |
| [PL-189](work/PL-189/) | Facts canvas entrances use their own fade instead of the motion tokens | Bug | Open |
| [PL-141](work/PL-141/) | History still shows raw names for many entries | Bug | Open |
| [PL-161](work/PL-161/) | Whole-section record conflicts still use code wording | Bug | Open |
| [PL-174](work/PL-174/) | The phone toast stack can still cover the Ask card or the top bar | Bug | Open |
| [PL-176](work/PL-176/) | Small buttons are under the touch size outside the Backlog sheet | Bug | Open |
| [PL-217](work/PL-217/) | Show-on-scroll parts can be tapped while nearly invisible, and scroll markers still crowd each other | Bug | Open |
| [PL-229](work/PL-229/) | Agent activity is two UIs for one thing, Stop runs off the edge, and loose ends remain | Bug | Open |
| [PL-234](work/PL-234/) | Make a demo loose ends: canned text on fields, a long way back, shared tab ids and old prototypes | Bug | Open |
| [PL-212](work/PL-212/) | The refactor board is too busy: make it simple to read at a glance | Enhancement | Open |
| [PL-052](work/PL-052/) | Decide on a phone | UI refactor | Open |
| [PL-053](work/PL-053/) | Layout on a phone | UI refactor | Open |
| [PL-139](work/PL-139/) | A dismissed report with no order disappears from view | Bug | Open |
| [PL-144](work/PL-144/) | Updates for no feature never leave the waiting folder | Bug | Open |
| [PL-142](work/PL-142/) | Visual direction checks miss some of the guide's limits | Bug | Open |
| [PL-159](work/PL-159/) | Broken backlog rows give the wrong refusal or none at build | Bug | Open |
| [PL-167](work/PL-167/) | Some own-words fields still lack the path warning or trim | Bug | Open |
| [PL-178](work/PL-178/) | Some missing-project errors give no next step | Bug | Open |
| [PL-201](work/PL-201/) | Autopilot tool picks: recommendation ignores effort, web sources offered without web, saved tools reorder | Bug | Open |
| [PL-230](work/PL-230/) | Research lists one competitor under two names and finds no complaints for the alias | Bug | Open |
| [PL-231](work/PL-231/) | Ask's changes skip autopilot's stricter drawing checks | Bug | Open |
| [PL-126](work/PL-126/) | Custom checklist definitions can't be seen or edited in Settings | Bug | Open |
| [PL-173](work/PL-173/) | Some iOS wording still reaches web-only features | Bug | Open |
| [PL-210](work/PL-210/) | Concept checks miss script-set page sizes and never check the prototype; errors show local paths | Bug | Open |
| [PL-158](work/PL-158/) | The desktop Backlog section is display-only and misses folder changes | Bug | Open |
| [PL-214](work/PL-214/) | Refactor research picks off-topic examples and has loose ends in the Mobbin check, downloads and file names | Bug | Open |
| [PL-222](work/PL-222/) | Concept backlog items carry assumptions, exclusions, size, dependencies and the approved revision | Enhancement | Open |
| [PL-220](work/PL-220/) | Every action and state in a slice traces to an acceptance example | Enhancement | Open |
| [PL-049](work/PL-049/) | Agree one repository format shared with ShapeShiftr2 | Enhancement | In progress |
| [PL-213](work/PL-213/) | Connect Mobbin from inside Playout | Enhancement | Open |
| [PL-199](work/PL-199/) | Turn an accepted refactor into backlog items | Enhancement | Open |
| [PL-233](work/PL-233/) | Reorder the backlog by hand, and sort, filter and group it | Enhancement | Open |
| [PL-045](work/PL-045/) | Compare editable Layout skills and tools for device-aware UX | Enhancement | Open |
| [PL-198](work/PL-198/) | The refactored version on the board, explained with arrows and stickies, changeable from Ask | Enhancement | Open |
| [PL-221](work/PL-221/) | Data and integration contracts travel with each work order | Enhancement | Open |
| [PL-223](work/PL-223/) | Readiness profiles for roles, accessibility, performance, privacy and success measurement | Enhancement | Open |
| [PL-224](work/PL-224/) | A portable, revision-pinned package for each work item, also readable over MCP | Enhancement | Open |
| [PL-225](work/PL-225/) | Publish work items to one issue tracker and read status back | Enhancement | Open |
| [PL-232](work/PL-232/) | Ask the agent to reorder the backlog any way, and keep backlog rules the agent follows when it adds items | Enhancement | Open |
| [PL-055](work/PL-055/) | Use Playout from an iPhone at home, away and offline | Enhancement | Open |
| [PL-226](work/PL-226/) | One set of readiness fields rendered as PRD, pitch or RFC, plus an API-first start with no screens | Enhancement | Open |
| [PL-227](work/PL-227/) | Team build policy: trunk or branches, tests first, cloud workers and a headless CI check | Enhancement | Open |
| [PL-228](work/PL-228/) | Figma frames, design-system packages and existing code as pinned sources, with Compose and React Native examples | Enhancement | Open |
| [PL-036](work/PL-036/) | Verify copied orders with a real outside agent | Enhancement | Open |
| [PL-038](work/PL-038/) | Verify agent sizing with recorded time and tokens | Enhancement | Open |
| [PL-039](work/PL-039/) | Verify the long Layout information card with a real agent | Enhancement | Open |
| [PL-041](work/PL-041/) | Verify real builders can change the second code folder | Enhancement | Open |
| [PL-042](work/PL-042/) | Verify the full folderless prototype walkthrough on macOS | Enhancement | Open |
| [PL-043](work/PL-043/) | Verify live Layout comments and notes with a real agent | Enhancement | Open |
| [PL-044](work/PL-044/) | Verify a real agent sees a corrected work order | Enhancement | Open |
| [PL-128](work/PL-128/) | Playbook blocking tests read source text instead of using the page | Bug | Open |
| [PL-150](work/PL-150/) | Other optional packages' requests can 404 when the package is absent | Bug | Open |
| [PL-155](work/PL-155/) | Project setup can leave local.json without playout.json | Bug | Open |
| [PL-156](work/PL-156/) | Image path checks disagree between the server and the repo checker | Bug | Open |
| [PL-164](work/PL-164/) | Own-write tracking lacks tests for its edge cases | Bug | Open |
| [PL-165](work/PL-165/) | Some Linux and lowercase machine paths stay in shared check commands | Bug | Open |
| [PL-179](work/PL-179/) | A failed agent start can leave a grandchild running | Bug | Open |
| [PL-192](work/PL-192/) | Browser tests can't click inside zoomed concept screens | Bug | Open |
| [PL-035](work/PL-035/) | Verify a full automatic fix and re-review with real agents | Enhancement | Open |
| [PL-037](work/PL-037/) | Verify native runtime evidence for the T3 Code benchmark | Enhancement | Open |
| [PL-137](work/PL-137/) | Other agent adapters may not run other folders' checks | Bug | Open |
| [PL-160](work/PL-160/) | Headless Chrome runs can still hang or start slowly | Bug | Open |
| [PL-040](work/PL-040/) | Verify the remaining agent connections with real runs | Enhancement | Open |
| [PL-218](work/PL-218/) | Backlog folder edge cases: nested repos, other projects' folders, Windows names, partial moves and no folder picker | Bug | Open |
