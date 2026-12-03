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

## 1. Lean work orders

Where we are, from the 12 work orders of measured attempt 7 (branch `attempts`):

- A small model built all 12 and 30 of 31 parts were found. The output is readable by an agent.
- About 17,000 tokens of text. The Given, When, Then is 5% of it. Conventions are 33%. 46% is lines repeated in at least half of the orders.
- An order estimated at a quarter day carries 23 conventions, 10 "waits for" lines and a file list with "a change outside this list is scope drift".
- Several failures the judges traced came from lines about how: "done" lines no agent or platform could meet (attempts 2 and 4), a "done" line that contradicted its drawing (3), files that never existed and a Cancel button the system never shows (7).

Wanted:

- An order says: the goal, Given, When, Then with empty and error, the drawn screens, what not to build, and what is still open.
- Components are named only when a person picked them, they were read from the repository, or a team rule sets them. Assumed ones are not printed.
- File lists and waiting order stay inside Playout for scheduling. They are not instructions to the agent.
- A convention appears only where it bears on the order. Project-wide rules are stated once, in one place.
- "Done when" describes behavior a person could observe. It names no test, file or mechanism.
- Estimates, ready checks, who confirmed what and why options were set aside stay with people.

Accept when: the same record is built from today's orders and from lean ones by the same agent, more than once each, and the lean ones are no worse on orders completed, stops, screens matching their drawings and code simplicity, with less time and fewer tokens.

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
