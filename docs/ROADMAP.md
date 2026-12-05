# Roadmap

## The standard: do not over-spec

Lane, 2026-12-03, verbatim:

> Note: In my research and in my personal experience, I have found that OVERSPECCING means:
> - worse agent outputs
> - more bugs
> - much much more token spend and time
>
> So this is a principle I want to judge this application against.
>
> The balance here should basically be, we give prototypes that help an agent understand what the desired functionality is. We don't try to describe HOW it must achieve those things.

Test for every line an agent is given: does it say what the person should be able to do or see, or a real limit the agent cannot find out for itself? If not, it goes.

## Notes, not a working mock (first in line: small, and notes are lost today)

Lane, 2026-12-03, verbatim:

> Another concept I almost went to deep on (overspec) and I want to resist that urge, and instead do something simpler. This should be built into the roadmap.
>
> I want the user to be able to specify things like animation. For example, when on a profile screen with the user's avatar at the top, the avatar and title bar should shrink when the user scrolls. I do NOT want to mock all the animations, navigation patterns, etc. creating a 'functional mock' in this tool. That's too deep and produces too much code for an agent to read. Slowing down real implementation for items that it would get right anyway (an ordered list in SwiftUI. It will always get the UI navigation behavior right). Instead, for something small like that, the user should be able to annotate. maybe they already can... but I want to ensure that it goes into the spec that the final agent would read.
>
> Do we support that already? What happens if a user marks up?

Where we are, tried on test data with a note on one part:

- The only way to mark up is a comment. It is treated as a disagreement: it blocks hand-off until the product seat and the engineering seat both back an outcome.
- While open, it is in the work order that builds the part, and in the agent brief.
- Settled by keeping the choice, it leaves every work order and the agent brief. The full spec shows it as "Settled: kept as it is", which reads as turned down.

Lane, 2026-12-03, verbatim, after seeing that:

> Re: markup. Since comments don't make it into the spec, we just need a simple way for the user to tell the agent 'add this to the spec'. If the user makes a comment that the agent can't add to the prototype, it should just tell the user so plainly, and add it to the spec.

Wanted:

- A person can tell the agent "add this to the spec" about a screen or a part. One simple action.
- A comment the agent cannot show in the prototype gets a plain answer that says so, and the comment is added to the spec. For example: "I can't show this in the prototype. I added it to the spec."
- What is added is a note, not a question. It needs no backing and blocks nothing.
- The agent that builds that screen or part reads it, in the person's words, in its work order and in the brief. No other order carries it.
- The note is marked on the drawing, can be edited or removed, and is part of the spec version.
- Playout does not mock the behavior. Nothing is written about what a platform already does by default.

Accept when: "the avatar and title bar shrink on scroll", written as a comment on a profile screen, is answered plainly, reaches the agent that builds that screen, appears in no other order and holds nothing up.

Status, 2026-12-03: built. A comment on a screen or part goes to an agent that redraws it in place. What a drawing cannot show becomes a note in the person's words, under "Notes for what you build" in only the orders that build that screen or part, and in the brief. Notes count in the spec version and block nothing. Lean orders keep them.

## 1. Lean work orders

Where we are, from the 12 work orders of measured attempt 7 (branch `attempts`):

- A small model built all 12 and 30 of 31 parts were found. The output is readable by an agent.
- About 17,000 tokens of text. The Given, When, Then is 5% of it. Conventions are 33%. 46% is lines repeated in at least half of the orders.
- An order estimated at a quarter day carries 23 conventions, 10 "waits for" lines and a file list with "a change outside this list is scope drift".
- Several failures the judges traced came from lines about how: "done" lines no agent or platform could meet (attempts 2 and 4), a "done" line that contradicted its drawing (3), files that never existed and a Cancel button the system never shows (7).

A review of the six packages connected on 2026-12-03 found more of the same: the project profile feeds agents the whole stack and assumed component bindings; the playbook can copy file lists, order dependencies and test-style "done" lines into orders; kits pass assumed API bindings and layout rules; Ask additions name mechanisms; engineering stops and one-scenario planning prescribe routing and file lists.

Wanted:

- An order says: the goal, Given, When, Then with empty and error, the drawn screens, what not to build, and what is still open.
- Components are named only when a person picked them, they were read from the repository, or a team rule sets them. Assumed ones are not printed.
- File lists and waiting order stay inside Playout for scheduling. They are not instructions to the agent.
- A convention appears only where it bears on the order. Project-wide rules are stated once, in one place.
- "Done when" describes behavior a person could observe. It names no test, file or mechanism.
- Estimates, ready checks, who confirmed what and why options were set aside stay with people.

Accept when: the same record is built from today's orders and from lean ones by the same agent, more than once each, and the lean ones are no worse on orders completed, stops, screens matching their drawings and code simplicity, with less time and fewer tokens.

Status, 2026-12-03: built, not yet proved. Every point under "Wanted" is how orders are written now. On the habit tracker demo, the 11 orders went from 59,526 to 17,390 characters, and repeated lines from 59% to 19%. Before and after orders, side by side: [research/lean-orders.md](research/lean-orders.md). The owner chose not to run the A/B build this round, so the acceptance test above is still open. Planning guidance now asks for observable "done" lines, but Playout still prints a "how" line if a planner writes one.

## 2. Correcting a spec after it leaves Playout

Where we are:

- When Playout runs the build, an agent's question holds the order and opens a thread. People reply, keep the choice or reopen the decision.
- "Report a gap" on a released order covers a build that differs, a state no scenario covers and a choice that needs changing. People only. Not yet connected in the running app.
- Every change gives the spec a new version id, takes back the hand-off and is logged. Choices and cuts can be restored.

Missing:

- An agent working outside Playout has no way to send anything back. The order says to explain in the pull request.
- No way to say "this line is wrong or cannot work" about anything that is not a product choice: a "done" line, a component, a file, a drawing.
- No readable version history: what changed between two versions, why, and which report caused it.

Wanted:

- From the repository, an agent or a person can report: the order, the spec version, the line, what happened and a suggested fix. It works when Playout is not running.
- The report shows in Playout on that line. A person accepts, edits or rejects it. The agent never edits the spec. A product change goes through its decision. A technical correction can be made directly by engineering.
- An accepted correction makes a new version with a readable change list. Older versions stay readable. Only the orders it affects reopen, and the next agent is told what changed.
- A correction that is true of the project is remembered, so the next spec does not repeat the mistake.

Accept when: an agent in a plain repository reports a line that cannot work, a person corrects it in Playout, the history shows both versions and the reason, and only the affected orders change.

Status, 2026-12-03: built, and passes on the habit tracker demo. Tried in the app: a report about a "Done when" line of the delete-habit order was corrected, and only that order reopened.

- An exported order ends with a short block to copy into `.playout/reports/`. `playout report` writes the same file. Neither needs Playout running. The `/playout` skill says how.
- The report shows in the Backlog on its line, and in the slice summary. Engineering corrects a work order line directly. A line from a scenario goes to its decision as a comment. A line about a drawing goes to its screen or part as a comment. Anyone can keep the line, with a reason.
- A correction is a new spec version with a "Changes" list in the spec, and the version before stays readable. Only the order the line is in reopens, and its next agent reads "Changed since you last saw it". A corrected project rule tells every order not yet built and reopens none.
- The owner can mark a correction true of the whole project. It is added to `.playout/AGENTS.md` under "Learned from builds".
- Not covered yet: a report written on another machine reaches Playout only if `.playout/reports/` is shared, for example committed. A report whose line cannot be found is shown at the top of its order with its original words. It cannot be pointed at another line: it stays open, or a person dismisses it with a reason, and the dismissed report stays there with who dismissed it and why.
- Added 2026-12-03: every backlog item has a Copy button that hands it to any agent harness, with where it stands and how to write back. The agent writes back how its order ended in `.playout/updates/` (or `playout update`), and Playout takes that in as the order's state, from an outside agent, undoable. See BACKLOG.md.
