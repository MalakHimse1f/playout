# Playout backlog

Open work on the Playout web app.

## How this works

- Each row links to an item folder. Give the folder path to the agent as its brief.
- A Bug has current behavior, desired behavior and a definition of done. An Enhancement has desired behavior, the user experience and a definition of done, plus a wireframe for UI changes. A UI refactor has intent, a definition of done, a current screenshot page and a wireframe. Keep only the files the item type calls for.
- No heading uses the words Plan or Steps.
- Write short, observable Gherkin scenarios. Wireframes are standalone grayscale still frames with a label per state. Use existing screenshots for current UI. If none are available, put “Screenshots needed” at the top of the page. Write “No UI change” for an enhancement without a wireframe.
- After the type line, item.md carries `Category:`, optional `Parent:` and `Blocks:`, `Serves:` and `Changes:` (`<screen>/<region>`, or `flow <name>`), as docs/REPOSITORY-FORMAT.md section 2 describes.
- Status is one of Queued, In progress, Needs decision, Done, Installed, Deployed. Start a Needs decision item with the product question. After it is answered, record the decision and move the item to Queued.
- Done, Installed and Deployed are finished. Finished rows stay at the bottom.
- Category, in this order: Serious bugs (untrue facts, or the user can't do the task), UI/UX (any UI or UX issue, UI refactors included), Moderate bugs (confusing or needs another path), Enhancements, New features, Minor bugs. Rows run in that order, smallest first within each. Work goes in file order; file a new item at its place in this order.
- Give each new item the next unused ID. File unrelated problems as new rows and folders. Run `node work/check.mjs` after editing the backlog.
- A panel judges finished work against the item’s definition of done. After it passes, delete the row and folder. Git keeps the history.

## Items

| ID | Title | Category | Type | Status |
| --- | --- | --- | --- | --- |
| [PL-529](work/PL-529/) | The Backlog step starts an agent proposal that costs tokens as soon as it opens, with no Propose items press | UI/UX | Bug | Queued |
| [PL-530](work/PL-530/) | When the project counts agent time, the Backlog step's schedule strip labels minutes as days | UI/UX | Bug | Queued |
| [PL-531](work/PL-531/) | At 360 px the Updated pill covers the page heading | UI/UX | Bug | Queued |
| [PL-538](work/PL-538/) | At 1440 px the step tabs fold into the picker once a feature shows the slice estimate, even with Agent activity idle | UI/UX | Bug | Queued |
| [PL-539](work/PL-539/) | Agent activity rows show the feature's id instead of its title | UI/UX | Bug | Queued |
| [PL-544](work/PL-544/) | A proposed feature card's spec link is labelled with a file path but opens the spec rendered from the record | UI/UX | Bug | Queued |
| [PL-552](work/PL-552/) | The schedule strip's play button, in-flight slot numbers, "days sooner" band and "a team rule" text still show only a delayed native tooltip | UI/UX | Bug | Queued |
| [PL-553](work/PL-553/) | At Fit, the schedule strip's day axis runs to the one-at-a-time total and leaves empty days on the right | UI/UX | Bug | Queued |
| [PL-554](work/PL-554/) | A sideways trackpad swipe over the schedule strip's label column does not scroll the strip | UI/UX | Bug | Queued |
| [PL-555](work/PL-555/) | The schedule strip's chip hover lift and chevron press use a fixed 0.4 s spring instead of the motion tokens | UI/UX | Bug | Queued |
| [PL-556](work/PL-556/) | At 360 px the schedule strip's zoom buttons wrap onto their own line under the play button | UI/UX | Bug | Queued |
| [PL-525](work/PL-525/) | At 1440 px the Agent activity chip cuts a finished run's name so it no longer says what ran or that it is done | UI/UX | Bug | Queued |
| [PL-522](work/PL-522/) | The open feature's Agent activity row names the agent twice | UI/UX | Bug | Queued |
| [PL-521](work/PL-521/) | While a build runs on an agent other than the routing default, the side pane's "What a build uses" still names the default | UI/UX | Bug | Queued |
| [PL-518](work/PL-518/) | On the Brief at 1440 px the top bar breaks the project name mid-word | UI/UX | Bug | Queued |
| [PL-519](work/PL-519/) | At 360 px the "How autopilot works" sheet covers the lower half of the Brief | UI/UX | Bug | Queued |
| [PL-510](work/PL-510/) | While a run is in progress the top bar calls it "Research" but Agent activity says "Researching" | UI/UX | Bug | Queued |
| [PL-511](work/PL-511/) | A run that ran stages and then waited says "Ground to Facts done" in the top bar while Agent activity says it waits | UI/UX | Bug | Queued |
| [PL-505](work/PL-505/) | The concept waiting line points people at Redraw decisions, which shows only to the lead and product seats | UI/UX | Bug | Queued |
| [PL-501](work/PL-501/) | On the home and project bars the Agent activity title is still cut mid-word | UI/UX | Bug | Queued |
| [PL-500](work/PL-500/) | At 1280 px the step tabs fold into the picker even with nothing running | UI/UX | Bug | Queued |
| [PL-481](work/PL-481/) | The start-up line about an interrupted concept step names the feature by its id and the concept by number | UI/UX | Bug | Queued |
| [PL-482](work/PL-482/) | After the refusal for a swap marker Playout did not write, the owner is not told how to clear it | UI/UX | Bug | Queued |
| [PL-486](work/PL-486/) | Other controls that open a popover never say whether it is open | UI/UX | Bug | Queued |
| [PL-493](work/PL-493/) | The Brief page says autopilot is running twice | UI/UX | Bug | Queued |
| [PL-491](work/PL-491/) | The Brief's refactor research card keeps its own Stop beside Agent activity | UI/UX | Bug | Queued |
| [PL-490](work/PL-490/) | The Make a demo card on the concepts canvas keeps its own Stop and live list beside Agent activity | UI/UX | Bug | Queued |
| [PL-497](work/PL-497/) | With Ask open, picking another element on the concepts canvas leaves Ask's Selected line on the old one | UI/UX | Bug | Queued |
| [PL-492](work/PL-492/) | With several autopilot agents at work, only the latest agent's line shows anywhere | UI/UX | Bug | Queued |
| [PL-459](work/PL-459/) | A visitor refused while a step runs is told to stop it, which only its starter can do | UI/UX | Bug | Queued |
| [PL-458](work/PL-458/) | Undo stays offered while Make a demo runs, and is gone once the demo lands | UI/UX | Bug | Queued |
| [PL-455](work/PL-455/) | After a demo tap on a shared id the selection outline lands on the next screen | UI/UX | Bug | Queued |
| [PL-252](work/PL-252/) | A slice size chart with one bar leaves most of its height empty | UI/UX | Bug | Queued |
| [PL-261](work/PL-261/) | The Runs and cost link under Measured so far hides under the sticky Build button | UI/UX | Bug | Queued |
| [PL-267](work/PL-267/) | Project page step dots and feature rows say nothing to screen readers | UI/UX | Bug | Queued |
| [PL-270](work/PL-270/) | Open slice 1's review shows raw JSON | UI/UX | Bug | Queued |
| [PL-271](work/PL-271/) | After the next round starts, the Layout banner says the drawing is behind the choices | UI/UX | Bug | Queued |
| [PL-279](work/PL-279/) | The hand-off panel's line about earlier skips grows each round and shows raw rule ids | UI/UX | Bug | Queued |
| [PL-281](work/PL-281/) | The decision picker in Required details cuts off its text and drops its arrow | UI/UX | Bug | Queued |
| [PL-287](work/PL-287/) | The Visual step still offers Accept and Reject after hand-off | UI/UX | Bug | Queued |
| [PL-292](work/PL-292/) | Long feature names on the project page are cut off with no way to read them | UI/UX | Bug | Queued |
| [PL-299](work/PL-299/) | A malformed backlog link shows a second error row in Backlog questions | UI/UX | Bug | Queued |
| [PL-303](work/PL-303/) | Ask's change entries lose their Undone state and can briefly show twice | UI/UX | Bug | Queued |
| [PL-308](work/PL-308/) | Builder lanes look alike when two builders use the same model | UI/UX | Bug | Queued |
| [PL-311](work/PL-311/) | The build dialog names the package folder as the repository | UI/UX | Bug | Queued |
| [PL-321](work/PL-321/) | Screen readers announce only the trust dialog's title | UI/UX | Bug | Queued |
| [PL-325](work/PL-325/) | The agent settings trust prompt shows only a Windows path and calls them shell commands | UI/UX | Bug | Queued |
| [PL-330](work/PL-330/) | Trust and build trusts nothing for a settings folder too large to read | UI/UX | Bug | Queued |
| [PL-334](work/PL-334/) | The partly removed work tree view is checked only by searching source text | UI/UX | Bug | Queued |
| [PL-335](work/PL-335/) | The trust dialog doesn't say a moved folder or another clone asks again, and names agents the project doesn't use | UI/UX | Bug | Queued |
| [PL-344](work/PL-344/) | A long merge refusal is squeezed into the dialog footer beside the buttons | UI/UX | Bug | Queued |
| [PL-348](work/PL-348/) | After a refusal in a dialog, focus drops to the page and Tab leaves the dialog | UI/UX | Bug | Queued |
| [PL-349](work/PL-349/) | Ready to merge still lists a merged work tree that was removed | UI/UX | Bug | Queued |
| [PL-355](work/PL-355/) | The kept-words toast's buttons are too small to tap and Dismiss drops focus | UI/UX | Bug | Queued |
| [PL-362](work/PL-362/) | Opening a question file from Decide's note drops keyboard focus | UI/UX | Bug | Queued |
| [PL-363](work/PL-363/) | While a scenario plays, the first key press on any Decide button only skips the playback | UI/UX | Bug | Queued |
| [PL-367](work/PL-367/) | The out-of-date orders note gives wrong advice for dropped orders and to visitors | UI/UX | Bug | Queued |
| [PL-375](work/PL-375/) | The Platforms fact can't be deferred with I don't know yet | UI/UX | Bug | Queued |
| [PL-376](work/PL-376/) | Platforms reads as the answer in some places and as the devices in others | UI/UX | Bug | Queued |
| [PL-378](work/PL-378/) | Picking a Platforms answer doesn't show what it would set | UI/UX | Bug | Queued |
| [PL-379](work/PL-379/) | At 360 px the floating zoom bar covers the lower part of an open fact card | UI/UX | Bug | Queued |
| [PL-383](work/PL-383/) | The Link to a backlog question button doesn't hint that a close match exists | UI/UX | Bug | Queued |
| [PL-387](work/PL-387/) | Focus is lost after Link and Unlink, and the chooser opens on its Link button | UI/UX | Bug | Queued |
| [PL-389](work/PL-389/) | At 360 px the Linked to read-only view text wraps in a narrow column | UI/UX | Bug | Queued |
| [PL-390](work/PL-390/) | The work order's engineering records can't be opened from the pane | UI/UX | Bug | Queued |
| [PL-412](work/PL-412/) | What transaction recovery refused or kept is never shown in the app | UI/UX | Bug | Queued |
| [PL-421](work/PL-421/) | The phone-build list on the project page doesn't update while you watch | UI/UX | Bug | Queued |
| [PL-422](work/PL-422/) | A phone build's card says Ready to merge twice, and still says it when part of its tree is gone | UI/UX | Bug | Queued |
| [PL-426](work/PL-426/) | A draft refused by Playout's own save says the file changed on disk | UI/UX | Bug | Queued |
| [PL-431](work/PL-431/) | An item opened from the project's Backlog list closes whenever the list repaints | UI/UX | Bug | Queued |
| [PL-443](work/PL-443/) | Decided assumptions can't be seen or reopened from the Spec | UI/UX | Bug | Queued |
| [PL-445](work/PL-445/) | The held-assumption detail in the document's ready check is cut off at 1440 px | UI/UX | Bug | Queued |
| [PL-470](work/PL-470/) | A failed change or Make a demo shows the owner the agent's check text with an internal after repair: prefix | UI/UX | Bug | Queued |
| [PL-471](work/PL-471/) | A failed Make a demo step keeps its Building concept label, struck through, instead of saying it failed | UI/UX | Bug | Queued |
| [PL-477](work/PL-477/) | A demo-only retry still says Working on this change and Changing the concept, and the earlier failure's toast stays up | UI/UX | Bug | Queued |
| [PL-190](work/PL-190/) | The selected concept screen shows a double ring | UI/UX | Bug | Queued |
| [PL-191](work/PL-191/) | Standalone feature pages show the feature id in the crumb | UI/UX | Bug | Queued |
| [PL-127](work/PL-127/) | Output mapping squashes the Choose picker for a disallowed source field | UI/UX | Bug | Queued |
| [PL-140](work/PL-140/) | Confirm dialogs focus the destructive button | UI/UX | Bug | Queued |
| [PL-175](work/PL-175/) | A downward pin bubble points away from its pin | UI/UX | Bug | Queued |
| [PL-188](work/PL-188/) | A confirmed fact card snaps shut while the rest glides | UI/UX | Bug | Queued |
| [PL-189](work/PL-189/) | Facts canvas entrances use their own fade instead of the motion tokens | UI/UX | Bug | Queued |
| [PL-141](work/PL-141/) | History still shows raw names for many entries | UI/UX | Bug | Queued |
| [PL-161](work/PL-161/) | Whole-section record conflicts still use code wording | UI/UX | Bug | Queued |
| [PL-174](work/PL-174/) | The phone toast stack can still cover the Ask card or the top bar | UI/UX | Bug | Queued |
| [PL-176](work/PL-176/) | Small buttons are under the touch size outside the Backlog sheet | UI/UX | Bug | Queued |
| [PL-217](work/PL-217/) | Show-on-scroll parts can be tapped while nearly invisible, and scroll markers still crowd each other | UI/UX | Bug | Queued |
| [PL-235](work/PL-235/) | Refactor board loose ends: unreadable captions at Fit, unexplained blank cells, raw research file and lost old findings | UI/UX | Bug | Queued |
| [PL-052](work/PL-052/) | Decide on a phone | UI/UX | UI refactor | Queued |
| [PL-053](work/PL-053/) | Layout on a phone | UI/UX | UI refactor | Queued |
| [PL-566](work/PL-566/) | The search tool tells the agent the Tavily key is in the "system keychain" on every platform, and nothing says how to save it | UI/UX | Bug | Queued |
| [PL-578](work/PL-578/) | A merge refusal shows git's raw "not uptodate" text and advises setting changes aside when that does not help | UI/UX | Bug | Queued |
| [PL-602](work/PL-602/) | The written spec calls demoted conventions and settled rules general practice and does not show why | UI/UX | Bug | Queued |
| [PL-610](work/PL-610/) | A Facts answer its cited file does not support says "Nothing in the project says so" beside that file and never shows why | UI/UX | Bug | Queued |
| [PL-613](work/PL-613/) | In the Owner seat, comment threads still say a comment closes once both seats back it | UI/UX | Bug | Queued |
| [PL-532](work/PL-532/) | playout run --auto stops for good when a fact can only be answered by engineering | Moderate bugs | Bug | Queued |
| [PL-533](work/PL-533/) | Scope's slice size and the Backlog step's total for the same slice disagree about threefold with nothing explaining it | Moderate bugs | Bug | Queued |
| [PL-534](work/PL-534/) | A crash between the BACKLOG.md write and the proposal's "written" mark lets a retry write the items again | Moderate bugs | Bug | Queued |
| [PL-535](work/PL-535/) | Two Playout processes on one project can both write the same backlog proposal | Moderate bugs | Bug | Queued |
| [PL-536](work/PL-536/) | backlog.json can list a next-slice item's work order that its own work_orders list leaves out | Moderate bugs | Bug | Queued |
| [PL-541](work/PL-541/) | In days or points a feature's items add up to more than Scope's size for the slice | Moderate bugs | Bug | Queued |
| [PL-542](work/PL-542/) | The work orders cover only half of a slice's decided scenarios | Moderate bugs | Bug | Queued |
| [PL-543](work/PL-543/) | An item that waits on a dropped item gets no warning and is written as not in this backlog | Moderate bugs | Bug | Queued |
| [PL-551](work/PL-551/) | The reduced-motion rule gives every CSS property a 0.01 ms transition, so layout read right after a style change is stale | Moderate bugs | Bug | Queued |
| [PL-557](work/PL-557/) | If the Backlog screen switches away from the list while a strip hint shows, the hint stays on screen | Moderate bugs | Bug | Queued |
| [PL-517](work/PL-517/) | Another Playout starting on the same folder can remove a new autopilot run's marker | Moderate bugs | Bug | Queued |
| [PL-515](work/PL-515/) | A killed refactor research run probably also says running forever | Moderate bugs | Bug | Queued |
| [PL-516](work/PL-516/) | After Stop, autopilot workers keep going and can write run.json over a new run | Moderate bugs | Bug | Queued |
| [PL-487](work/PL-487/) | Agent activity opened from a replaced top bar loses focus on Escape and closes on resize | Moderate bugs | Bug | Queued |
| [PL-240](work/PL-240/) | An ask counts as answered by an exception granted for another slice | Moderate bugs | Bug | Queued |
| [PL-248](work/PL-248/) | Outcomes loses the Limit exceptions tile once any agent spend is recorded | Moderate bugs | Bug | Queued |
| [PL-249](work/PL-249/) | A slice handed off before the team rules counts as over in the tile and table but not in the chart | Moderate bugs | Bug | Queued |
| [PL-253](work/PL-253/) | Runs and cost and Measured so far disagree after slice 1 | Moderate bugs | Bug | Queued |
| [PL-262](work/PL-262/) | Opening a feature can land on a different step than the project page shows | Moderate bugs | Bug | Queued |
| [PL-264](work/PL-264/) | One unreadable feature record breaks the whole project page | Moderate bugs | Bug | Queued |
| [PL-266](work/PL-266/) | A feature that is not a concept never shows Spec as its current step | Moderate bugs | Bug | Queued |
| [PL-268](work/PL-268/) | Slice 2's first review overwrites slice 1's review file | Moderate bugs | Bug | Queued |
| [PL-269](work/PL-269/) | A work order's hand-off quotes an earlier slice's build of the same order | Moderate bugs | Bug | Queued |
| [PL-272](work/PL-272/) | Slice 2 can be planned from slice 1's screens before it is laid out again | Moderate bugs | Bug | Queued |
| [PL-275](work/PL-275/) | Layout problems on rows that share a part id still look new after an insert | Moderate bugs | Bug | Queued |
| [PL-276](work/PL-276/) | Redraw and arrangement answers have no size limit | Moderate bugs | Bug | Queued |
| [PL-282](work/PL-282/) | Slice 2's spec counts slice 1's built scenarios as scenarios to build | Moderate bugs | Bug | Queued |
| [PL-284](work/PL-284/) | Reports on an order's capability, profile or policy lines may match no line | Moderate bugs | Bug | Queued |
| [PL-285](work/PL-285/) | One order that fails to render breaks a feature's whole report list | Moderate bugs | Bug | Queued |
| [PL-288](work/PL-288/) | A hand-edited .playout/.gitignore that drops settled reports gets no warning | Moderate bugs | Bug | Queued |
| [PL-291](work/PL-291/) | One unreadable linked item file hides every waiting mark for its folder | Moderate bugs | Bug | Queued |
| [PL-295](work/PL-295/) | The Visual sample's side navigation can draw unreadable accent text | Moderate bugs | Bug | Queued |
| [PL-296](work/PL-296/) | Nothing outside Decide says why a backlog-linked decision is still open | Moderate bugs | Bug | Queued |
| [PL-297](work/PL-297/) | Linking or unlinking a D-NN in one feature leaves the other feature's open pages stale | Moderate bugs | Bug | Queued |
| [PL-298](work/PL-298/) | A record that is not valid JSON is left out of the project-wide D-NN links | Moderate bugs | Bug | Queued |
| [PL-302](work/PL-302/) | Ask's questions and changes about a concept vanish in a new tab | Moderate bugs | Bug | Queued |
| [PL-306](work/PL-306/) | A line report a builder writes during a build never reaches Playout | Moderate bugs | Bug | Queued |
| [PL-307](work/PL-307/) | Stopped builder calls are missing from the feature's runs | Moderate bugs | Bug | Queued |
| [PL-309](work/PL-309/) | A phone build of a monorepo package is refused as not a repository top | Moderate bugs | Bug | Queued |
| [PL-312](work/PL-312/) | Hand-off instructions for a monorepo package name only the work tree top | Moderate bugs | Bug | Queued |
| [PL-313](work/PL-313/) | A monorepo owned by another account is silently built in place | Moderate bugs | Bug | Queued |
| [PL-315](work/PL-315/) | A cloned record.json can still override routing and research settings | Moderate bugs | Bug | Queued |
| [PL-317](work/PL-317/) | Autopilot custom tools from a cloned playout.json reach agent prompts without asking | Moderate bugs | Bug | Queued |
| [PL-318](work/PL-318/) | A review started by an outside agent's done is not started again after trusting | Moderate bugs | Bug | Queued |
| [PL-323](work/PL-323/) | An agent picked outside routing stops with an error instead of asking to trust its settings | Moderate bugs | Bug | Queued |
| [PL-324](work/PL-324/) | Gemini loads .env files that the agent settings check does not count | Moderate bugs | Bug | Queued |
| [PL-328](work/PL-328/) | A phone build stops its agents when the work tree's settings differ from the folder | Moderate bugs | Bug | Queued |
| [PL-331](work/PL-331/) | A command-line build that starts during a web Discard can open a work tree being removed | Moderate bugs | Bug | Queued |
| [PL-337](work/PL-337/) | A folder placed where a deleted work tree used to be inherits its repository's agent settings trust | Moderate bugs | Bug | Queued |
| [PL-340](work/PL-340/) | Any failed git merge in a work tree is reported as changes that conflict with the build | Moderate bugs | Bug | Queued |
| [PL-341](work/PL-341/) | A merge that stops between committing review leftovers and the reset makes every retry refuse | Moderate bugs | Bug | Queued |
| [PL-342](work/PL-342/) | A build after a partial merge throws away the unmerged part's commits without a word | Moderate bugs | Bug | Queued |
| [PL-345](work/PL-345/) | A review after a merged part's work tree is gone runs folder checks in the wrong place | Moderate bugs | Bug | Queued |
| [PL-346](work/PL-346/) | Some merge refusals after a partial merge say something untrue | Moderate bugs | Bug | Queued |
| [PL-350](work/PL-350/) | A field can still put the person's older words back over a later outside change | Moderate bugs | Bug | Queued |
| [PL-351](work/PL-351/) | A refresh that adds the same short word elsewhere makes a removed field's words count as sent | Moderate bugs | Bug | Queued |
| [PL-352](work/PL-352/) | Results that arrive while a word is being composed are held back and can land out of order | Moderate bugs | Bug | Queued |
| [PL-353](work/PL-353/) | Fields outside the main page, such as the Ask input, lose words on a refresh | Moderate bugs | Bug | Queued |
| [PL-354](work/PL-354/) | The next question's answer box gets the words typed in the previous one | Moderate bugs | Bug | Queued |
| [PL-357](work/PL-357/) | Taking an answer back or a new Open question file leaves the backlog failing its check | Moderate bugs | Bug | Queued |
| [PL-359](work/PL-359/) | A crash between writing record.json and its question file is not replayed on startup | Moderate bugs | Bug | Queued |
| [PL-360](work/PL-360/) | After adding the Custom answers line Decide says the file was changed since Playout wrote it | Moderate bugs | Bug | Queued |
| [PL-364](work/PL-364/) | Another export file that can't be written still stops the whole rebuild | Moderate bugs | Bug | Queued |
| [PL-377](work/PL-377/) | There is no way back to devices that follow the Platforms answer | Moderate bugs | Bug | Queued |
| [PL-380](work/PL-380/) | A Platforms answer with no targets effect never shows the note when the devices differ | Moderate bugs | Bug | Queued |
| [PL-386](work/PL-386/) | Linking a chosen decision to a file that can't hold its answer is allowed | Moderate bugs | Bug | Queued |
| [PL-393](work/PL-393/) | The opened-before-pinning flag is wrong for some gaps | Moderate bugs | Bug | Queued |
| [PL-399](work/PL-399/) | Two Playouts on one project can settle each other's live swaps and runs | Moderate bugs | Bug | Queued |
| [PL-457](work/PL-457/) | Two Playouts on one project, or a git pull, can still mix a concept during a change or Make a demo | Moderate bugs | Bug | Queued |
| [PL-400](work/PL-400/) | A swap that can't replace previous/ loses Undo without a word | Moderate bugs | Bug | Queued |
| [PL-401](work/PL-401/) | An autopilot run that can't put its earlier concepts back hides them until the next start | Moderate bugs | Bug | Queued |
| [PL-405](work/PL-405/) | A stuck git command in a work tree request hangs it forever | Moderate bugs | Bug | Queued |
| [PL-406](work/PL-406/) | A review merge can stop at a commit signing prompt | Moderate bugs | Bug | Queued |
| [PL-411](work/PL-411/) | Ready-made transaction files and whole settings saves still take their revision at staging time | Moderate bugs | Bug | Queued |
| [PL-415](work/PL-415/) | A complete save with no audit entry can be undone after a crash and an outside edit | Moderate bugs | Bug | Queued |
| [PL-416](work/PL-416/) | A staged transaction carried in a cloned repository's .playout folder is replayed | Moderate bugs | Bug | Queued |
| [PL-419](work/PL-419/) | A phone build's item is Done before the build is merged, and stays Done after Discard | Moderate bugs | Bug | Queued |
| [PL-420](work/PL-420/) | Merge and discard refusals log local paths that the phone key can read | Moderate bugs | Bug | Queued |
| [PL-425](work/PL-425/) | Settings saves made only on the server still refuse an open draft | Moderate bugs | Bug | Queued |
| [PL-433](work/PL-433/) | Wireframe styles in the item reader may not load for visitors on another machine | Moderate bugs | Bug | Queued |
| [PL-434](work/PL-434/) | A heading Playout accepts can still fail the repository's own heading check | Moderate bugs | Bug | Queued |
| [PL-435](work/PL-435/) | Make a backlog reads heading rules from the primary folder even when writing to another | Moderate bugs | Bug | Queued |
| [PL-440](work/PL-440/) | Required states are checked only for screen scenarios in a slice that is screen work | Moderate bugs | Bug | Queued |
| [PL-441](work/PL-441/) | The desktop Backlog pane works out its own Ready to hand off and ignores acceptance | Moderate bugs | Bug | Queued |
| [PL-442](work/PL-442/) | The guess that a brief asks for a screen still misfires | Moderate bugs | Bug | Queued |
| [PL-447](work/PL-447/) | Decisions on assumption wording that has changed linger and count in the spec version | Moderate bugs | Bug | Queued |
| [PL-448](work/PL-448/) | The evidence check ignores folder labels in projects with several code folders | Moderate bugs | Bug | Queued |
| [PL-465](work/PL-465/) | A change's check problems number screens in the whole concept's order, so the repair can name the wrong screen | Moderate bugs | Bug | Queued |
| [PL-466](work/PL-466/) | Make a demo spends two agent calls and then fails when a drawn screen sets the page size | Moderate bugs | Bug | Queued |
| [PL-467](work/PL-467/) | A change checks only its own screens for script-set page sizes, so an older screen can lose the change | Moderate bugs | Bug | Queued |
| [PL-468](work/PL-468/) | A drawn screen whose script never ends holds each page-size check for about 50 seconds and hides the other screens' results | Moderate bugs | Bug | Queued |
| [PL-469](work/PL-469/) | A page size set by a timer after about 600 ms is not caught by the render check | Moderate bugs | Bug | Queued |
| [PL-475](work/PL-475/) | Ask's Try again on a change sends the element picked at retry time, not the one the change was sent with | Moderate bugs | Bug | Queued |
| [PL-476](work/PL-476/) | Kept change screens serve any later change with the same words and elements, not only the failed job's Try again | Moderate bugs | Bug | Queued |
| [PL-139](work/PL-139/) | A dismissed report with no order disappears from view | Moderate bugs | Bug | Queued |
| [PL-144](work/PL-144/) | Updates for no feature never leave the waiting folder | Moderate bugs | Bug | Queued |
| [PL-142](work/PL-142/) | Visual direction checks miss some of the guide's limits | Moderate bugs | Bug | Queued |
| [PL-159](work/PL-159/) | Broken backlog rows give the wrong refusal or none at build | Moderate bugs | Bug | Queued |
| [PL-167](work/PL-167/) | Some own-words fields still lack the path warning or trim | Moderate bugs | Bug | Queued |
| [PL-178](work/PL-178/) | Some missing-project errors give no next step | Moderate bugs | Bug | Queued |
| [PL-201](work/PL-201/) | Autopilot tool picks: recommendation ignores effort, web sources offered without web, saved tools reorder | Moderate bugs | Bug | Queued |
| [PL-230](work/PL-230/) | Research lists one competitor under two names and finds no complaints for the alias | Moderate bugs | Bug | Queued |
| [PL-231](work/PL-231/) | Ask's changes skip autopilot's stricter drawing checks | Moderate bugs | Bug | Queued |
| [PL-126](work/PL-126/) | Custom checklist definitions can't be seen or edited in Settings | Moderate bugs | Bug | Queued |
| [PL-173](work/PL-173/) | Some iOS wording still reaches web-only features | Moderate bugs | Bug | Queued |
| [PL-158](work/PL-158/) | The desktop Backlog section is display-only and misses folder changes | Moderate bugs | Bug | Queued |
| [PL-214](work/PL-214/) | Refactor research picks off-topic examples and has loose ends in the Mobbin check, downloads and file names | Moderate bugs | Bug | Queued |
| [PL-560](work/PL-560/) | On Linux, findBrowser() finds no browser unless PLAYOUT_CHROME is set | Moderate bugs | Bug | Queued |
| [PL-567](work/PL-567/) | Claude Code web research is told to use Brave or Firecrawl if their key is set where it runs, but it has no shell to read a key | Moderate bugs | Bug | Queued |
| [PL-568](work/PL-568/) | The research prompt says Tavily is connected even when its server rejects the key or cannot be reached | Moderate bugs | Bug | Queued |
| [PL-579](work/PL-579/) | A merge back silently replaces an ignored file of the owner's at a path the build adds | Moderate bugs | Bug | Queued |
| [PL-580](work/PL-580/) | When main moved but the files could not follow and main could not be moved back, a retry does not bring the files up | Moderate bugs | Bug | Queued |
| [PL-587](work/PL-587/) | Unlinking a view whose folder label the project no longer has leaves its question file marked as Playout's view | Moderate bugs | Bug | Queued |
| [PL-588](work/PL-588/) | A question file that could not be given back after its link was dropped is never tried again | Moderate bugs | Bug | Queued |
| [PL-592](work/PL-592/) | Merging a feature branch that edits BACKLOG.md is still refused because of the phone builds' uncommitted statuses | Moderate bugs | Bug | Queued |
| [PL-593](work/PL-593/) | A status set on the desktop Backlog page, left uncommitted, still blocks merging a branch that edits BACKLOG.md | Moderate bugs | Bug | Queued |
| [PL-594](work/PL-594/) | If Playout stops between setting aside its backlog statuses and putting them back, they are lost | Moderate bugs | Bug | Queued |
| [PL-603](work/PL-603/) | A stated rule demoted by the evidence check disappears from every work order's Project rules | Moderate bugs | Bug | Queued |
| [PL-604](work/PL-604/) | The cited-claim check needs every exact word, so true claims backed by code or paraphrased are demoted | Moderate bugs | Bug | Queued |
| [PL-605](work/PL-605/) | Pinned profile lines are never checked against the file they cite | Moderate bugs | Bug | Queued |
| [PL-614](work/PL-614/) | The Owner's backing and departure approvals overwrite a teammate's, and custom backing roles can still show as missing after the Owner settles | Moderate bugs | Bug | Queued |
| [PL-548](work/PL-548/) | A concept assumption that affects the whole product reaches the items | Enhancements | Enhancement | Queued |
| [PL-549](work/PL-549/) | A held item's decision file offers the real alternatives instead of a generic Another answer | Enhancements | Enhancement | Queued |
| [PL-527](work/PL-527/) | The server sends the list of stages each job ran, and the page uses it | Enhancements | Enhancement | Queued |
| [PL-520](work/PL-520/) | After a restart, Agent activity lists an autopilot run Playout marked stopped | Enhancements | Enhancement | Queued |
| [PL-508](work/PL-508/) | Each waiting reason's instruction is kept in one place, so a new reason cannot show no instruction | Enhancements | Enhancement | Queued |
| [PL-499](work/PL-499/) | After a demo tap opens another screen, the spec follows the screen now shown | Enhancements | Enhancement | Queued |
| [PL-488](work/PL-488/) | A test covers another popover closing the Agent activity panel | Enhancements | Enhancement | Queued |
| [PL-485](work/PL-485/) | The start-up line for an interrupted concept step names files relative to the concept, not the raw disk error | Enhancements | Enhancement | Queued |
| [PL-464](work/PL-464/) | The repository format says a change, an Undo and Make a demo never run together on a concept | Enhancements | Enhancement | Queued |
| [PL-463](work/PL-463/) | A test covers the setup page following the running setup job from the reply | Enhancements | Enhancement | Queued |
| [PL-456](work/PL-456/) | A test opens the concepts canvas and checks that the demo passes its shown screen to the spec | Enhancements | Enhancement | Queued |
| [PL-472](work/PL-472/) | Make a demo renders the same stored screens again on every repair | Enhancements | Enhancement | Queued |
| [PL-260](work/PL-260/) | Slice labels share one wording helper | Enhancements | Enhancement | Queued |
| [PL-220](work/PL-220/) | Every action and state in a slice traces to an acceptance example | Enhancements | Enhancement | Queued |
| [PL-561](work/PL-561/) | CI runs the browser tests | Enhancements | Enhancement | Queued |
| [PL-562](work/PL-562/) | ci.yml reads contents only and cancels a superseded run | Enhancements | Enhancement | Queued |
| [PL-563](work/PL-563/) | The repository has SECURITY.md and CONTRIBUTING.md | Enhancements | Enhancement | Queued |
| [PL-569](work/PL-569/) | Each autopilot tool shows its last result | Enhancements | Enhancement | Queued |
| [PL-570](work/PL-570/) | A git skill is pinned to a commit and shows its license and scripts before it is turned on | Enhancements | Enhancement | Queued |
| [PL-581](work/PL-581/) | The merge back copies only what it needs before moving main, so large builds do not double disk use | Enhancements | Enhancement | Queued |
| [PL-589](work/PL-589/) | Saves made as transactions also give back question files whose link they drop | Enhancements | Enhancement | Queued |
| [PL-606](work/PL-606/) | The evidence check also reads refs with two files, a path followed by words, or a file with no extension | Enhancements | Enhancement | Queued |
| [PL-049](work/PL-049/) | Agree one repository format shared with ShapeShiftr2 | New features | Enhancement | In progress |
| [PL-213](work/PL-213/) | Connect Mobbin from inside Playout | New features | Enhancement | Queued |
| [PL-199](work/PL-199/) | Turn an accepted refactor into backlog items | New features | Enhancement | Queued |
| [PL-233](work/PL-233/) | Reorder the backlog by hand, and sort, filter and group it | New features | Enhancement | Queued |
| [PL-045](work/PL-045/) | Compare editable Layout skills and tools for device-aware UX | New features | Enhancement | Queued |
| [PL-198](work/PL-198/) | The refactored version on the board, explained with arrows and stickies, changeable from Ask | New features | Enhancement | Queued |
| [PL-221](work/PL-221/) | Data and integration contracts travel with each work order | New features | Enhancement | Queued |
| [PL-223](work/PL-223/) | Readiness profiles for roles, accessibility, performance, privacy and success measurement | New features | Enhancement | Queued |
| [PL-224](work/PL-224/) | A portable, revision-pinned package for each work item, also readable over MCP | New features | Enhancement | Queued |
| [PL-225](work/PL-225/) | Publish work items to one issue tracker and read status back | New features | Enhancement | Queued |
| [PL-232](work/PL-232/) | Ask the agent to reorder the backlog any way, and keep backlog rules the agent follows when it adds items | New features | Enhancement | Queued |
| [PL-055](work/PL-055/) | Use Playout from an iPhone at home, away and offline | New features | Enhancement | Queued |
| [PL-226](work/PL-226/) | One set of readiness fields rendered as PRD, pitch or RFC, plus an API-first start with no screens | New features | Enhancement | Queued |
| [PL-227](work/PL-227/) | Team build policy: trunk or branches, tests first, cloud workers and a headless CI check | New features | Enhancement | Queued |
| [PL-228](work/PL-228/) | Figma frames, design-system packages and existing code as pinned sources, with Compose and React Native examples | New features | Enhancement | Queued |
| [PL-571](work/PL-571/) | Connect Brave Search and Firecrawl to Claude Code research runs | New features | Enhancement | Queued |
| [PL-572](work/PL-572/) | Connect keyed tools to Codex research runs | New features | Enhancement | Queued |
| [PL-573](work/PL-573/) | Connect the Figma MCP server for the draw step | New features | Enhancement | Queued |
| [PL-574](work/PL-574/) | Connect MCP servers a person adds to autopilot, running only commands the owner configured | New features | Enhancement | Queued |
| [PL-537](work/PL-537/) | Raw HTML in agent text still reaches a written item.md | Minor bugs | Bug | Queued |
| [PL-540](work/PL-540/) | On a waiting run's Agent activity row the time wraps onto a line of its own | Minor bugs | Bug | Queued |
| [PL-545](work/PL-545/) | An item's Needs decision line still reads as open after its decision file is answered | Minor bugs | Bug | Queued |
| [PL-546](work/PL-546/) | Exclusions that differ only in case or punctuation both show on an item | Minor bugs | Bug | Queued |
| [PL-547](work/PL-547/) | An assumption question starting with "Recommendation:" or "- A:" breaks the item's decision file | Minor bugs | Bug | Queued |
| [PL-558](work/PL-558/) | An open strip hint catches the first Escape even when focus is elsewhere | Minor bugs | Bug | Queued |
| [PL-559](work/PL-559/) | When the schedule strip is already at Fit, the Fit button's label states a fact instead of naming its action | Minor bugs | Bug | Queued |
| [PL-526](work/PL-526/) | A stopped run's stages show "Not run" or "waiting" instead of stopped | Minor bugs | Bug | Queued |
| [PL-524](work/PL-524/) | Agent-start events can be trimmed, so a page rebuilding a long job can name an older agent | Minor bugs | Bug | Queued |
| [PL-523](work/PL-523/) | Between a new stage's route line and its agent starting, Agent activity still names the previous agent | Minor bugs | Bug | Queued |
| [PL-509](work/PL-509/) | While research runs, its Agent activity line shows the start-up note instead of what the agent is doing | Minor bugs | Bug | Queued |
| [PL-512](work/PL-512/) | The open feature's failed run row capitalizes the error and shows only the last one, unlike the server's row | Minor bugs | Bug | Queued |
| [PL-513](work/PL-513/) | A finished run whose stages the playbook all skipped is named just "Run" in Agent activity | Minor bugs | Bug | Queued |
| [PL-514](work/PL-514/) | The open feature's ended run row says how long it took while other ended rows say how long ago | Minor bugs | Bug | Queued |
| [PL-507](work/PL-507/) | The command line suggests --auto for the facts and decisions waits without saying what it accepts unreviewed | Minor bugs | Bug | Queued |
| [PL-504](work/PL-504/) | A waiting run's Open link in Agent activity goes to the feature, not the step where people can act | Minor bugs | Bug | Queued |
| [PL-503](work/PL-503/) | At 360 px the bar still gets a width limit for the Agent activity title while the title is hidden | Minor bugs | Bug | Queued |
| [PL-506](work/PL-506/) | The command line has no command to confirm a fact, so its facts waiting hint can only point to the app or --auto | Minor bugs | Bug | Queued |
| [PL-502](work/PL-502/) | The top bar tests load the page once with --dump-dom, so they cannot catch the step tabs folding after a width or label change | Minor bugs | Bug | Queued |
| [PL-496](work/PL-496/) | A closing popover stays in the page for 200 ms and matches a plain popover selector | Minor bugs | Bug | Queued |
| [PL-494](work/PL-494/) | Focus is lost from Show in Agent activity when an autopilot step finishes | Minor bugs | Bug | Queued |
| [PL-495](work/PL-495/) | The focused autopilot row shows no focus ring when Agent activity opens from a click | Minor bugs | Bug | Queued |
| [PL-498](work/PL-498/) | Research the market and competitors starts unticked for an autopilot concept and saves market false | Minor bugs | Bug | Queued |
| [PL-489](work/PL-489/) | On a phone the Agent activity sheet's focus ring is square over its rounded corners | Minor bugs | Bug | Queued |
| [PL-483](work/PL-483/) | Comments in writeDemo and undoChange still say a change or Undo interrupted earlier | Minor bugs | Bug | Queued |
| [PL-484](work/PL-484/) | A leftover .next/ with no swap marker is reported at start-up as an interrupted step that removed its unfinished files | Minor bugs | Bug | Queued |
| [PL-461](work/PL-461/) | The Undo refusal does not name the running job beside its words | Minor bugs | Bug | Queued |
| [PL-460](work/PL-460/) | Refactor research and layout alternatives keep their own words when a step is running | Minor bugs | Bug | Queued |
| [PL-462](work/PL-462/) | Make a demo while the autopilot draws a concept says it has no screens instead of what is running | Minor bugs | Bug | Queued |
| [PL-450](work/PL-450/) | The settings base test doubles the drive letter on Windows and always fails there | Minor bugs | Bug | Queued |
| [PL-451](work/PL-451/) | The comment on APP_POLICY still credits appProblems, which nothing calls since PL-208 | Minor bugs | Bug | Queued |
| [PL-452](work/PL-452/) | A failed Make a demo write and an Autopilot failure still show the raw file system message | Minor bugs | Bug | Queued |
| [PL-453](work/PL-453/) | A demo tap's canned text renames a select's first option and does nothing on a checkbox or radio | Minor bugs | Bug | Queued |
| [PL-454](work/PL-454/) | A demo built before PL-234 keeps the old player until it is rebuilt or changed | Minor bugs | Bug | Queued |
| [PL-473](work/PL-473/) | The page-size render check always uses a 402x874 frame, so a size set for another device width is missed | Minor bugs | Bug | Queued |
| [PL-474](work/PL-474/) | A failed change's message has no period between the disk error and the concept is as it was | Minor bugs | Bug | Queued |
| [PL-478](work/PL-478/) | The repository format row for kept change screens says they are kept only after a failed demo rebuild | Minor bugs | Bug | Queued |
| [PL-479](work/PL-479/) | A kept change file with a null screen entry makes every change request for that concept fail | Minor bugs | Bug | Queued |
| [PL-480](work/PL-480/) | Kept change files of concepts an autopilot run replaced stay until the next change or Make a demo | Minor bugs | Bug | Queued |
| [PL-241](work/PL-241/) | A code folder that is not its own git repository never runs its setup command | Minor bugs | Bug | Queued |
| [PL-242](work/PL-242/) | The checker and the app disagree on "No UI change: …" | Minor bugs | Bug | Queued |
| [PL-243](work/PL-243/) | The repository format does not place out/generated.json | Minor bugs | Bug | Queued |
| [PL-244](work/PL-244/) | About 26 tests always fail on Windows, and some layout tests are flaky there | Minor bugs | Bug | Queued |
| [PL-246](work/PL-246/) | Outcomes wording about exceptions is out of date | Minor bugs | Bug | Queued |
| [PL-247](work/PL-247/) | The exception history misses exceptions cleared by restores before PL-081 | Minor bugs | Bug | Queued |
| [PL-251](work/PL-251/) | Outcomes says "1 days" | Minor bugs | Bug | Queued |
| [PL-250](work/PL-250/) | With no slice limit, Outcomes still says every slice is inside the limit | Minor bugs | Bug | Queued |
| [PL-255](work/PL-255/) | Outcomes delivery leaves out work stamped exactly at the round start | Minor bugs | Bug | Queued |
| [PL-256](work/PL-256/) | Records with a round missing its start time split runs and exceptions by different rules | Minor bugs | Bug | Queued |
| [PL-254](work/PL-254/) | Fix-round allowance and Outcomes round spend are tested only by reading source text | Minor bugs | Bug | Queued |
| [PL-259](work/PL-259/) | A slice with no work orders shows Review the build disabled | Minor bugs | Bug | Queued |
| [PL-257](work/PL-257/) | playout review on the command line runs on a slice with nothing built | Minor bugs | Bug | Queued |
| [PL-263](work/PL-263/) | The default step list and the stage-to-step map are each written out twice | Minor bugs | Bug | Queued |
| [PL-273](work/PL-273/) | Records changed early in slice 2 before PL-265 still show Layout | Minor bugs | Bug | Queued |
| [PL-274](work/PL-274/) | A layout problem that counts list items looks new when the list grows | Minor bugs | Bug | Queued |
| [PL-278](work/PL-278/) | Profile correction box: Cancel drops focus and an old error comes back | Minor bugs | Bug | Queued |
| [PL-277](work/PL-277/) | Focus after a reload or a closed dialog can land on the wrong control | Minor bugs | Bug | Queued |
| [PL-280](work/PL-280/) | Every skip request stores the scope slice-1 | Minor bugs | Bug | Queued |
| [PL-283](work/PL-283/) | The guard against reading slot answers directly misses most core modules | Minor bugs | Bug | Queued |
| [PL-286](work/PL-286/) | Report matching compares every printed line with every kept line | Minor bugs | Bug | Queued |
| [PL-289](work/PL-289/) | Adopting a folder with an older Playout .gitignore does not offer the update | Minor bugs | Bug | Queued |
| [PL-290](work/PL-290/) | Changing Playout's ignore rules is caught only by a hash test that does not say what else to update | Minor bugs | Bug | Queued |
| [PL-293](work/PL-293/) | The Concepts canvas keeps its own dark-background check, so the home indicator stays black on dark concepts | Minor bugs | Bug | Queued |
| [PL-294](work/PL-294/) | Font family lists mishandle BlinkMacSystemFont and quoted names with commas | Minor bugs | Bug | Queued |
| [PL-300](work/PL-300/) | Reading a record with backlog links reads every feature's record | Minor bugs | Bug | Queued |
| [PL-301](work/PL-301/) | A backlog link with a non-string folder is read differently by Decide and the server | Minor bugs | Bug | Queued |
| [PL-304](work/PL-304/) | The concept toast offers Undo without checking the viewer is the owner | Minor bugs | Bug | Queued |
| [PL-310](work/PL-310/) | Outcomes shows no repository for a monorepo package | Minor bugs | Bug | Queued |
| [PL-314](work/PL-314/) | The build panel and guard are slow on a large monorepo | Minor bugs | Bug | Queued |
| [PL-319](work/PL-319/) | Saving settings can trust a command that a pull changed in the same instant | Minor bugs | Bug | Queued |
| [PL-320](work/PL-320/) | The trust dialog labels local.json commands like Settings commands and hides where setup runs | Minor bugs | Bug | Queued |
| [PL-322](work/PL-322/) | playout attempt --trust leaves its output folder trusted forever | Minor bugs | Bug | Queued |
| [PL-326](work/PL-326/) | playout attempt with an ACP agent fails on a sample with agent settings | Minor bugs | Bug | Queued |
| [PL-329](work/PL-329/) | node_modules inside an agent settings folder is left out of its trust check | Minor bugs | Bug | Queued |
| [PL-332](work/PL-332/) | A deleted feature's work tree is kept forever when another feature has an order with its id | Minor bugs | Bug | Queued |
| [PL-333](work/PL-333/) | A tag that points at a tree stops deleted-feature cleanup in its repository | Minor bugs | Bug | Queued |
| [PL-336](work/PL-336/) | Agent settings trust given before PL-327 stays in trusted-commands.json forever | Minor bugs | Bug | Queued |
| [PL-338](work/PL-338/) | On macOS a project reached through a differently cased path asks for agent settings trust again | Minor bugs | Bug | Queued |
| [PL-339](work/PL-339/) | No test covers agent settings trust for git work trees made with relative paths | Minor bugs | Bug | Queued |
| [PL-347](work/PL-347/) | Git's text in merge refusals can still carry parts of local paths | Minor bugs | Bug | Queued |
| [PL-356](work/PL-356/) | The kept-words toast stays over the join dialog and reads its whole list again | Minor bugs | Bug | Queued |
| [PL-358](work/PL-358/) | The note about a question file names BACKLOG.md instead of the folder in multi-folder projects | Minor bugs | Bug | Queued |
| [PL-361](work/PL-361/) | A question file Playout can't create at all shows no note | Minor bugs | Bug | Queued |
| [PL-365](work/PL-365/) | Adding a project doesn't say which features were left with out-of-date orders | Minor bugs | Bug | Queued |
| [PL-366](work/PL-366/) | Plain words for EPERM say read-only when Windows means the file is locked | Minor bugs | Bug | Queued |
| [PL-368](work/PL-368/) | Out-of-date order notes repeat in the log, give one reason for many files, and stay after the orders are cleared | Minor bugs | Bug | Queued |
| [PL-369](work/PL-369/) | Playout's own bookkeeping files are counted as exported files and served as feature files | Minor bugs | Bug | Queued |
| [PL-372](work/PL-372/) | The Research tab keeps its done tick while Ground is out of date | Minor bugs | Bug | Queued |
| [PL-374](work/PL-374/) | The Brief wires replay their animation once when the board settles after load | Minor bugs | Bug | Queued |
| [PL-381](work/PL-381/) | After Confirm or Change to this answer, focus drops to the page on every fact card | Minor bugs | Bug | Queued |
| [PL-382](work/PL-382/) | A number key above a fact card's answer count switches step | Minor bugs | Bug | Queued |
| [PL-384](work/PL-384/) | Close-title matching treats weekly and week as different words | Minor bugs | Bug | Queued |
| [PL-388](work/PL-388/) | Unlinking a view is not byte-exact when its Answer section ended oddly | Minor bugs | Bug | Queued |
| [PL-391](work/PL-391/) | The exported order file doesn't give each engineering reference's id | Minor bugs | Bug | Queued |
| [PL-392](work/PL-392/) | The project's feature list doesn't flag gaps opened before engineering references were pinned | Minor bugs | Bug | Queued |
| [PL-394](work/PL-394/) | A stop in a gap of a gap citing a grandparent reference by its bare id is routed to the wrong owner | Minor bugs | Bug | Queued |
| [PL-395](work/PL-395/) | Pane lists without bullets may not be read as lists by VoiceOver | Minor bugs | Bug | Queued |
| [PL-398](work/PL-398/) | A folder swapped for a link between the write check and the write is still followed | Minor bugs | Bug | Queued |
| [PL-402](work/PL-402/) | One corrupt file stops or skips start-up recovery for more than itself | Minor bugs | Bug | Queued |
| [PL-403](work/PL-403/) | The autopilot swap doesn't retry when Windows reports a file busy | Minor bugs | Bug | Queued |
| [PL-404](work/PL-404/) | File errors still carry local paths into job errors and Undo's error reply | Minor bugs | Bug | Queued |
| [PL-409](work/PL-409/) | The test helper that waits for a job leaves it running when it gives up | Minor bugs | Bug | Queued |
| [PL-410](work/PL-410/) | A Windows link refusal skips every check in the PL-084 reports test | Minor bugs | Bug | Queued |
| [PL-413](work/PL-413/) | Two settings tests use a Mac-only path and fail on Windows | Minor bugs | Bug | Queued |
| [PL-414](work/PL-414/) | recovery.log grows without limit | Minor bugs | Bug | Queued |
| [PL-417](work/PL-417/) | Transaction recovery drops leftovers on any path error and refuses a file named twice | Minor bugs | Bug | Queued |
| [PL-423](work/PL-423/) | A failed old phone build gives no branch name and no Needs a person | Minor bugs | Bug | Queued |
| [PL-424](work/PL-424/) | The phone-build list has no list role and its card headings skip a level | Minor bugs | Bug | Queued |
| [PL-427](work/PL-427/) | Playout's own-save record misses other tabs and grows while the page stays open | Minor bugs | Bug | Queued |
| [PL-428](work/PL-428/) | The changed-on-disk message can stay after the draft is writable again | Minor bugs | Bug | Queued |
| [PL-429](work/PL-429/) | A change made just after Playout's own save can be counted as Playout's own | Minor bugs | Bug | Queued |
| [PL-430](work/PL-430/) | Recovery log lines can be faked by a cloned file name, and a kindless check allows feature files | Minor bugs | Bug | Queued |
| [PL-432](work/PL-432/) | Inline code in an item shows as literal backticks in the reader | Minor bugs | Bug | Queued |
| [PL-436](work/PL-436/) | A written concept proposal can be written again after a restart | Minor bugs | Bug | Queued |
| [PL-437](work/PL-437/) | A link inside a wireframe can load another site inside the reader | Minor bugs | Bug | Queued |
| [PL-438](work/PL-438/) | Backlog list rows have a row role but their cells don't | Minor bugs | Bug | Queued |
| [PL-444](work/PL-444/) | The spec and the ready check count assumptions differently | Minor bugs | Bug | Queued |
| [PL-446](work/PL-446/) | The Answer dialog loses the typed answer when saving fails, and focus lands on the wrong button | Minor bugs | Bug | Queued |
| [PL-449](work/PL-449/) | Assumption limits are only in the page: answer length, secrets and which files evidence may read | Minor bugs | Bug | Queued |
| [PL-036](work/PL-036/) | Verify copied orders with a real outside agent | Minor bugs | Enhancement | Queued |
| [PL-038](work/PL-038/) | Verify agent sizing with recorded time and tokens | Minor bugs | Enhancement | Queued |
| [PL-039](work/PL-039/) | Verify the long Layout information card with a real agent | Minor bugs | Enhancement | Queued |
| [PL-041](work/PL-041/) | Verify real builders can change the second code folder | Minor bugs | Enhancement | Queued |
| [PL-042](work/PL-042/) | Verify the full folderless prototype walkthrough on macOS | Minor bugs | Enhancement | Queued |
| [PL-043](work/PL-043/) | Verify live Layout comments and notes with a real agent | Minor bugs | Enhancement | Queued |
| [PL-044](work/PL-044/) | Verify a real agent sees a corrected work order | Minor bugs | Enhancement | Queued |
| [PL-128](work/PL-128/) | Playbook blocking tests read source text instead of using the page | Minor bugs | Bug | Queued |
| [PL-150](work/PL-150/) | Other optional packages' requests can 404 when the package is absent | Minor bugs | Bug | Queued |
| [PL-155](work/PL-155/) | Project setup can leave local.json without playout.json | Minor bugs | Bug | Queued |
| [PL-156](work/PL-156/) | Image path checks disagree between the server and the repo checker | Minor bugs | Bug | Queued |
| [PL-164](work/PL-164/) | Own-write tracking lacks tests for its edge cases | Minor bugs | Bug | Queued |
| [PL-165](work/PL-165/) | Some Linux and lowercase machine paths stay in shared check commands | Minor bugs | Bug | Queued |
| [PL-179](work/PL-179/) | A failed agent start can leave a grandchild running | Minor bugs | Bug | Queued |
| [PL-192](work/PL-192/) | Browser tests can't click inside zoomed concept screens | Minor bugs | Bug | Queued |
| [PL-035](work/PL-035/) | Verify a full automatic fix and re-review with real agents | Minor bugs | Enhancement | Queued |
| [PL-037](work/PL-037/) | Verify native runtime evidence for the T3 Code benchmark | Minor bugs | Enhancement | Queued |
| [PL-137](work/PL-137/) | Other agent adapters may not run other folders' checks | Minor bugs | Bug | Queued |
| [PL-160](work/PL-160/) | Headless Chrome runs can still hang or start slowly | Minor bugs | Bug | Queued |
| [PL-040](work/PL-040/) | Verify the remaining agent connections with real runs | Minor bugs | Enhancement | Queued |
| [PL-218](work/PL-218/) | Backlog folder edge cases: nested repos, other projects' folders, Windows names, partial moves and no folder picker | Minor bugs | Bug | Queued |
| [PL-564](work/PL-564/) | The README's License section leaves out third-party notices and the changed-file rule | Minor bugs | Bug | Queued |
| [PL-575](work/PL-575/) | A saved Tavily key with a space in it fails the whole research step | Minor bugs | Bug | Queued |
| [PL-576](work/PL-576/) | A research run's error output drops lines with "Bearer " but keeps a bare Tavily key | Minor bugs | Bug | Queued |
| [PL-577](work/PL-577/) | Reading a saved key on Windows can delay a research run's first step by up to 8 seconds | Minor bugs | Bug | Queued |
| [PL-582](work/PL-582/) | Two merge tests in test/http/work-trees.test.js fail on a machine with global core.autocrlf on | Minor bugs | Bug | Queued |
| [PL-583](work/PL-583/) | A held index.lock in the owner's folder is reported as "main is busy" | Minor bugs | Bug | Queued |
| [PL-584](work/PL-584/) | A repository using git's reftable storage gets git's raw text instead of "main is busy" | Minor bugs | Bug | Queued |
| [PL-585](work/PL-585/) | On git older than 2.36 the owner's post-merge hook is silently skipped | Minor bugs | Bug | Queued |
| [PL-586](work/PL-586/) | A commit made in the owner's folder in the moment between moving main and writing its files records the build reversed | Minor bugs | Bug | Queued |
| [PL-590](work/PL-590/) | On Windows the playout answer CLI tests look for the script at a C:\C:\ path | Minor bugs | Bug | Queued |
| [PL-591](work/PL-591/) | After a redraft renames a linked decision, its question file is linked again only on the next redraft | Minor bugs | Bug | Queued |
| [PL-595](work/PL-595/) | The check whether a merge leaves BACKLOG.md alone uses git diff, which can run the owner's diff drivers | Minor bugs | Bug | Queued |
| [PL-596](work/PL-596/) | The activity-status and live-removed-field browser tests fail under full-suite load on Windows | Minor bugs | Bug | Queued |
| [PL-597](work/PL-597/) | A phone build that ends while a merge back waits for the lock can make the merge refuse wrongly | Minor bugs | Bug | Queued |
| [PL-598](work/PL-598/) | Putting set-aside statuses back into BACKLOG.md is not atomic | Minor bugs | Bug | Queued |
| [PL-599](work/PL-599/) | A status the owner set by hand to the same value a build wrote is dropped without a word when the branch changes that cell | Minor bugs | Bug | Queued |
| [PL-600](work/PL-600/) | The project write lock can go stale during a slow checkout under it | Minor bugs | Bug | Queued |
| [PL-607](work/PL-607/) | The shared stage-test fixture's stack line is itself unsupported by its PROJECT.md | Minor bugs | Bug | Queued |
| [PL-608](work/PL-608/) | A web ref without https:// is read as a file and demotes its line | Minor bugs | Bug | Queued |
| [PL-609](work/PL-609/) | On a case-sensitive file system a ref whose case differs from the file name demotes its line | Minor bugs | Bug | Queued |
| [PL-611](work/PL-611/) | Accepting a demoted fact's assumption as the default is lost once an agent or the stand-in answers it | Minor bugs | Bug | Queued |
| [PL-615](work/PL-615/) | Scope's suggested cut skips decisions the Owner settled, so it can tell the Owner no cut is enough | Minor bugs | Bug | Queued |
| [PL-616](work/PL-616/) | In the Owner seat, "Choose this" on a thread leaves a double backing when the settle is refused, and stays pressable while it is sent | Minor bugs | Bug | Queued |
| [PL-617](work/PL-617/) | The Owner seat passes checks meant only for agents | Minor bugs | Bug | Queued |
| [PL-618](work/PL-618/) | Applying a kit preset trusts approvals sent in the request, so one approval marked owner passes from any seat | Minor bugs | Bug | Queued |
