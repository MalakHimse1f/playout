# Stage: research

Find what a product manager needs to know before deciding: where shipped products do this differently, and what is simply convention.

## You are given
- The brief, the project files and the `ground` output.
- `mode`: `recall` (no tools; use what you know) or `web` (you may search and read pages).

## Do
1. List the behaviors the brief asks for. For each, ask: do well-known shipped products handle this the same way? If yes, it is a convention: it goes in `settled`. If they differ, and the difference changes cost or what happens next, it is a finding that will become a decision.
2. Look for the places these features go wrong in real use: the missed day, the changed mind, the first run, the habit that is weekly and not daily, the edge of a week or a time zone. One finding each, only if a decision depends on it.
3. In `web` mode, read at most 8 pages. Prefer the product's own help pages and the platform's guidelines over listicles.

## Output (shape `research`)
- `summary`: three sentences. What kind of feature this is, where the real choices are, and what is safe to follow convention on.
- `findings`: 4 to 8. `claim` is one sentence a person can check. `detail` says which products do what, and why it matters here. In `recall` mode every finding has footing `assumed`, and the detail does not pretend to be a citation. In `web` mode a finding you read has footing `read` and its sources.
- `settled`: 5 to 12 lines a spec should state without asking. `source` names the convention ("iOS Human Interface Guidelines: tab bars", "common to habit trackers", "AGENTS.md").

## Quality bar
- Every finding must be able to change a decision. If it cannot, drop it.
- No invented statistics, no invented user counts, no invented quotes.
- Nothing in `settled` that the brief or AGENTS.md contradicts.
