# PL-034: Verify parallel builders and stop recovery with real agents

Enhancement
Category: Serious bugs
Serves: Better tools
Changes: flow parallel builders

## Desired behavior

```gherkin
Scenario: Watch parallel builders
  Given a slice has independent released orders and multiple real builders are enabled
  When the owner builds the slice
  Then the builder rows show the active agents working concurrently and identify their orders
```

Verified 2026-12-06 on Windows: holds. A throwaway Node project (three independent released work orders HT-1, HT-2 and HT-3, each one file plus a test) was built from the Backlog page of a dev server on a spare port with a disposable PLAYOUT_HOME. The crew was a Claude Code Sonnet lead and two Claude Code Haiku builders ("Habit rules and input validation", "Dates, streaks and history"), three at once. The lead's call took 2.6 s; 4 s after Start build the banner read "3 agents working, up to 3 at once, step 1 of 1" with three lanes, each naming its agent and its order (Haiku → HT-1 Habits repeat daily or weekly, Haiku → HT-2, Haiku → HT-3), and three claude.exe processes ran under the server at once (.report-shots/PL-034-1.png). A lane names its builder's use line only in the chip's tooltip, so two builders on the same model look alike at a glance.

## Desired user experience and UI

No UI change.

## Definition of done

```gherkin
Scenario: Stop after edits
  Given a real parallel build has changed tracked code and the repository also contains the owner’s uncommitted edits
  When the owner stops the build
  Then the unfinished builder changes are recoverable on the saved branch and the working tree is back at the last commit plus the owner’s original edits
```

Decided 2026-12-05 by the orchestrator for Lane (Lane may change it): since PL-047 a build runs in its own work tree made from the last commit, so the owner's uncommitted edits stay in the owner's folder and never enter the build. This scenario is checked in both places: the build's work tree must be back at the last commit, and the owner's folder must still hold the owner's edits byte for byte.

Verified 2026-12-06 on Windows: holds. Before the build the owner's folder had an uncommitted edit to the tracked README.md and a new untracked owner-notes.txt (SHA-256 recorded). Stop was pressed 20 s in, while the three builders ran and the work tree showed a tracked change (src/habits.js modified, test/habits.test.js new). The clean-up took about 1.5 s and read "Build stopped and cleaned up: the unfinished work is saved on the branch playout/stopped-habit-tracker-20261206-0724, and the 4 files the agents changed are back as they were at the last commit" with all four steps ticked (.report-shots/PL-034-2.png). After it: the saved branch is one commit on top of the last commit with src/habits.js, src/streak.js, test/habits.test.js and an agent's .playout/reports line report; the work tree's git status was empty at the last commit; the owner's README.md and owner-notes.txt matched their hashes and main had not moved; no claude.exe process was left under the server. Output quality: small and sound. HT-1 kept to the slice's "Do not build: the weekly way (later)" line, rejected { perWeek: n } and wrote a line report naming the conflict with its goal, which the test project's goal had caused (it wrote the report in the work tree's .playout/reports, where Playout does not read reports, so it never reached Playout's report list, and Stop moved it to the saved branch with the rest); HT-2's streak walks back day by day in UTC and handles "today not done yet"; HT-3 had not written yet when stopped. The builders' stopped calls are not listed among the runs.

Reviewed 2026-12-06: both scenarios hold for how Playout builds today. Every build the owner starts (from the page, the command line or the phone) runs in the feature's own work tree for each folder under git, so the owner's folder is never the build's working tree. test/http/stop-in-work-tree.test.js now checks this path without real agents: two builders at once from the page, then Stop. It checks the saved branch, that the work tree is clean at its last commit, and that the owner's branch, tracked edit and untracked file are unchanged byte for byte. This verification does not cover folders that a build works on in place, in the owner's folder: a folder not under git, and a folder inside a repository whose top lies outside the project folder (Playout treats that folder as not under git). For those, Stop saves nothing and puts nothing back, and the build's first note says the folder is not under git.
