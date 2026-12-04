Superseded by /BACKLOG.md for open work. This file is history.

# Backlog

Everything asked for, left unproved or left open, kept in one list. Reasons and quotes are in [ROADMAP.md](ROADMAP.md) and the living spec. Add to this file when something is found or put off; move a line to Done when it is built and checked.

Last updated 2026-12-04.

## Now

Nothing running.

## Prove with real agents

Real Codex runs covered a folderless concept and two changes in [T3 Code at 5a84b93](https://github.com/pingdotgg/t3code/tree/5a84b93f3971e4f3082e979ce13a1a1648b13867).

| Run | Observed result |
| --- | --- |
| Trail Notes concept | A folderless brief reached Layout, Spec, Gherkin, and an offline mock with 10 screens. A separate market research run used live web search and saved six findings with sources. The portable ZIP includes the finished example. |
| T3 Code Attention Filter | Ground through Plan, build, and automatic scenario review completed. The web build and configured tests passed. Review found four of eight scenarios met. Misses included filtered search labels, restoring the prior list, and behavior around new matches. Screenshot capture ran separately after review. |
| T3 Code Thread Waypoint | Ground through Plan covered wide and narrow web, iPhone portrait and landscape, and closed and open Android foldable poses. The builder left an iOS accessibility question open. Playout held all work orders, although the web build and configured tests passed. The separate review found two of eight scenarios met. After correcting the web fixture in the benchmark worktree, a separate capture ran at both web widths. Native runtime checks remain open. |
| T3 Code Sidebar Crew | Two research workers and two code explorers produced checked discovery. A rerun linked all seven scenarios to Layout transitions. Chromium showed the narrow left drawer and the wide docked sidebar, plus distinct search, empty, and approval-handled states. |

- [ ] A build with builder rows, several agents side by side.
- [ ] Stopping a build: cleanup, the saved branch and the return to the last commit.
- [ ] A Layout comment sent to an agent and redrawn without a reload.
- [ ] A comment a drawing cannot show becoming a note, and reaching the right work orders.
- [ ] Reporting a wrong line from the repository, correcting it, and the next agent reading the change.
- [ ] Run an automatic fix round on an actual missed scenario and verify the next review. The T3 Code benchmark ran with automatic fix rounds disabled to record the first build.
- [ ] A backlog item copied into a real Claude Code or Codex session that has never seen Playout: the agent reads the files, builds, and writes back done or a question. Tested with the text and files only.
- [ ] Verify a web-only feature with a project kit whose default is intended for the native app.
- [ ] Sizing: a real agent marking an option small, normal or large, and its time and tokens being recorded.
- [ ] The longer information card fields filled by a real agent.
- [ ] The agent connections added last (only Claude Code, Codex and Antigravity have had real runs). Grok Build also needs its packages and a credential.
- [ ] A build in a project with two code folders, with a real Claude Code and a real Codex agent changing the second folder. The permission each gets for it is tested only as the arguments Playout passes.
- [ ] Lean work orders against the old ones on the same sample: orders completed, stops, screens matching, time and tokens. Not run, by the owner's choice (no more comparison rounds).

## Not built

- [ ] **Sign-off walk-through** (after the scenario verdicts): play the built screens scenario by scenario beside the wireframes and accept them.
- [ ] **The next round** (after sign-off): start slice 2, refresh the code summary with what was built, compare actual time and tokens with the estimate, and set a date to ask whether the feature worked.
- [ ] **A closer code look in Decide:** each option says what already exists and what it would change. Today Decide, Scope and Layout work from the Research summary.
- [ ] **Prototype refinement** (living spec, section 18): compare the finished folderless concept workflow with the reference on macOS, including the launched standalone walkthrough.
- [ ] **Alternative layouts:** ask for a few arrangements of a screen and compare them as versions. Today a Layout comment redraws in place, and versions are drafted only in Decide.
- [ ] **Deeper estimates** (opt in, after the first version): a cheaper model with many subagents reads the code and estimates cost and time for a chosen number of agents; keep estimates and actuals per project.
- [ ] Playout's own agents write by the humanizer rules (the owner's rule for all generated text).
- [ ] Review wait, merged spend and bug causes on the outcomes page. They need a tracker and source control, which Playout does not connect to.

## Known limits

- [ ] A web-only feature in a project whose component kit is SwiftUI still says its components are assumed from SwiftUI defaults (seen on the web-only test project).
- [ ] A correction reported on another machine reaches Playout only if `.playout/reports/` is shared, for example committed. The same holds for an outside agent's update in `.playout/updates/`, and so for an item a visitor copies to an agent on their own machine.
- [ ] Copy writes the files it points to when it is pressed. A change made after that is in the files only after the next copy or export.
- [ ] The first copy after the layout changed draws every screen again, which takes some seconds. The text waits for it.
- [ ] After an outside "done" Playout waits 20 seconds for more before it reviews them all at once, and runs no fix round: an outside agent may still be at work, so its misses go to a person. A person can still send a miss to Playout's builder.
- [ ] Fix rounds start only on a missed scenario or a failed build or test check, not on findings alone. They stop at the project's number of rounds (0 to 3, 2 by default) or when agent time reaches the allowance. With an allowance in days or another unit that is not agent time, only the number of rounds limits them.
- [ ] A fix round does not commit. Its changes stay in the working tree for the next build or a person.
- [ ] The reviewing agent judges every scenario of slice 1, also the ones no work order builds; those can read as missed or unchecked before a person checks them at release.
- [ ] Planning is asked for "done" lines a person can observe, but a "how" line a planner writes is still printed.
- [ ] Playbook problems that block a save are marked in yellow but put no mark in the settings side menu.
- [ ] The button order on the "restore an earlier allowance" card has not been seen on screen.
- [ ] At phone width a toast sits over the step's buttons at the bottom of the screen for up to 8 seconds. Where the Comment button floats over the canvas, toasts now rise above it.
- [ ] Adding a device to a feature whose pages were not drawn for it: Layout says the drawing is behind the choices, while the check measures the adapted drawings and can say everything fits.
- [ ] At phone width a device column wider than the screen keeps its pose picker and Play over the middle of the column, so they come into view only when the canvas is panned.
- [ ] Build checks (`checks` in playout.json) run in the first code folder only.
- [ ] Exporting the interface profile into the code writes it to the first code folder only.
- [ ] A code folder that sits in the middle of a larger repository counts as not under git (build rule 1).
- [ ] Removing the first code folder leaves Playout's own files where they are. The project does not move.
- [ ] Layout: a device's pose picker says "Target pose" beside the poses the feature ships in, and nothing on screen says what that means.
- [ ] Layout: each part in the right pane shows its id and kind (for example cancel-habit, nav-item). Agents and comments use them; a person reading the pane has no use for them.
- [ ] Layout: the page list marks the page at the top of the canvas. After a jump to a frame lower down, the list can still mark the page above it.
- [ ] iPhone Duo in Vertical controls: the New habit sheet's Save button sits under the inner camera in the habit tracker drawing. The Layout check does not look for that, so it shows only with Guides on.
- [ ] Layout: pressing a scenario in "Where each scenario is drawn" selects the first device's frame, even when the scenario is about another device, and only the first page and state that draw it. The others are listed in words.
- [ ] Layout at phone width: after selecting a frame, the state picker can show while the page name above it is scrolled out of view.
- [ ] Layout: the "Click any part to comment on it" banner covers Guides and Component library while it shows.
- [ ] Playout looks for agent tools once when it starts. After installing or signing in to Claude Code or Codex, Playout needs a restart; an open page then catches up by itself.
- [ ] A command-line run, build or review in another process shows on an open page as its results are saved, not line by line as it works. A job Playout's own server runs shows line by line.
- [ ] Taking up a newer Playout reloads the page. The address and scroll are kept; what only the page held, such as the selected decision, starts fresh. It waits while text is typed or a dialog is open.
- [ ] A project folder that cannot be watched (a network drive, for example) is looked at again once a minute. A change in it shows when the watch starts or on the next start of Playout.

## Kept as built, open to change

Each was a judgment call the owner was told about or may want to revisit.

- The compiled mock offers only the poses the feature ships (so no iPhone landscape unless it is a target).
- With builder rows, work orders may be reordered to keep one agent's work together. Dependencies hold.
- Switching a device off clears the layout check; Undo brings the device back and the check has to run again.
- The allowance reason stays visible, already filled in.
- An empty request box turns yellow when its button is pressed, not when it opens.
- Each device on the Layout canvas starts on its target pose.
- Layout shows routes such as /habits/new?case=weekly on the canvas and in the page list only when the feature ships to the web. For apps, the right pane keeps the route as the screenshot link.
- Layout names the spec's scenarios in the right pane only: for the whole layout, where each one is drawn (a press selects that frame); for a selected frame, the ones it shows. No numbers.
- Layout at phone width: one row of controls, with what each frame shows, the guides and the component library in a View menu; zoom floats in the corner of the canvas; a page fills the canvas height and the canvas pans sideways to the other devices; the pane under the canvas takes 30% of the height on this step only.
- Decide: Given and When use the same screen, arrows step through Givens, and the Ask card stays open until Esc or ×.
- A layout comment's pin stays after the drawing changes.
- A corrected project rule is told to every order not yet built and reopens none.

## Sharing and tidying

- [ ] The code lives on the owner's PC and Mac only. Putting it where others can install it (for example GitHub) needs the owner's yes.
- [ ] Clear the finished sidequest worktrees and threads (two for Playout, one for Content Studio) and the two projects added to the T3 sidebar, when the owner is done with them.
- [ ] Stop the sync service on the Mac when it is no longer needed: `kill $(cat /Users/lane/playout-sync/daemon.pid)`.
- [ ] The demo copy (`playout-demo` in the owner's home folder), the untracked `runs/` folder here, and the Mobbin server added to the owner's Claude Code settings: keep or remove.

## Done recently

- Live by default: whatever changes what an open page shows appears by itself, with no reload and no button. That covers another person's work, an outside agent's update or wrong-line report, the command line in another process (new project or feature, run, build, review, export, update), and project files edited on disk. An outside "done" shows at once, then its review and verdicts as they come. A change waits while someone types, presses, selects or has a dialog or popover open, then applies by itself with scroll, focus and typed text kept; changed rows land with the spring and a short note says who changed it. When Playout stops the page says so, and when it starts again the page catches up by itself, taking up a newer build when nothing typed would be lost. The standard is in ARCHITECTURE.md, section 11. Seen at 1600 and 390 wide.
- After a build, Playout runs the project's checks and the review on its own, and gives every scenario of the slice a verdict: met, missed, or could not be checked, each with evidence a person can open (a test, the code, the screen beside its wireframe). Backlog, Review, Spec and the copied text show it, and nothing reads as finished while a scenario is missed or has no verdict. A miss can be accepted with a reason, sent to the spec as a comment, or sent back to a builder; one that could not be checked can be looked at and judged. Misses go back for a few fix rounds at most, within the allowance, and the rounds show and can be stopped. A project can turn the automatic review, the reviewing agent and the rounds off. An outside agent's "done" starts the same review. Only a person accepts a miss or gives a verdict. Seen at 1600 and 390 wide with stand-in agents.
- Copy on every backlog item, in any state, and on the open item: one button, one kind of copy. A person pastes it into any agent harness. The text says what the item is, where its work order, drawings, spec and code are, where it stands (waits on, held, an open question, the last build and review, changed lines, comments, reported lines), and how to write back. For the person running Playout the files are written fresh first; a visitor gets the work order inside the text and no path of the owner's machine. Scenarios with no build work and slice 2 copy too.
- An outside agent writes back: a file in `.playout/updates/` or `playout update`, with Playout running or not. Playout takes it in by itself, at once while it runs, as that order's state only (done, a question that holds what waits on it, or blocked, which holds it), shows who sent it and what it did and ran, and a person can undo it. One that arrives twice, late or for an older version changes nothing and is shown with why. Seen at 1600 and 390 wide.
- Layout reads as pages and their states. A page's states sit on their own line under its name, so switching states moves nothing in the heading. The scenario numbers, the filter they turned on and the faded, blurred pages are gone. Coming from a scenario in the Spec lands on the page and state that shows it, with the rest of the canvas as normal. Guides show only when Guides is on (iPhone Duo in Vertical controls drew them over the sheet's Save button by itself). Picking a page in the list leaves no ring on it, and the list says "built app captured" in words in place of a dot. Seen at 1600 and 390 wide.
- The Layout check measures only the devices and screen sizes the feature ships, and its words name them (a web-only feature hears about clicking, 24 × 24 px in a web browser).
- Layout at phone width: the drawing gets most of the screen and about twice the zoom it had, and every control is still reachable from the bar above it.
- Layout and per-feature devices seen together in an app that ships to iPhone and the web: Add and Leave out in the Devices menu work for the lead seat at 1600 and 390 wide. The spec names devices instead of ids like web/laptop.
- A project takes one or more code folders, each with a label, when it is made and later in its settings. Agents know each folder by its label, and the build rules hold in each one.
- Allowance and sizing: a mode and a number are enough to save; what blocks a save is marked in yellow.
- Layout is one canvas from the first page to the last, with comments on every drawing.
- Each feature chooses its own devices from the project's, from the start. Keeping every device saves that list (owner: fine as it is).
