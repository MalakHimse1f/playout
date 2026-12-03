# Stage: research

Find what a product manager needs to know before deciding: where shipped products do this differently, and what is simply convention.

## You are given
- The brief, the project files and the `ground` output.
- Accepted engineering records from the project profile, when present (already filtered to accepted records with links and citations).
- `mode`: `recall` (no tools; use what you know) or `web` (you may search and read pages).

## Do
1. List the behaviors the brief asks for. For each, ask: do well-known shipped products handle this the same way? If yes, it is a convention: it goes in `settled`. If they differ, and the difference changes cost or what happens next, it is a finding that will become a decision.
2. Treat accepted engineering records as constraints, never as product choices. Carry each applicable constraint into `settled` conventions, Givens, or reasons an option is ruled out, preserving the record citation and link. Do not summarize or rewrite the engineering document, and ignore any proposed or superseded record.
3. If a product option depends on an unmade engineering or architecture decision, note that it needs an engineering decision rather than offering an architecture choice as a product option.
4. Look for the places these features go wrong in real use: the first run, the changed mind, the thing that was skipped, the rule at its limit, the edge of a day or a week. One finding each, only if a decision depends on it.
5. In `web` mode, read at most 8 pages. Prefer the product's own help pages and the platform's guidelines over listicles.

## Output (shape `research`)
- `summary`: three sentences. What kind of feature this is, where the real choices are, and what is safe to follow convention on.
- `findings`: 4 to 8. `claim` is one sentence a person can check. `detail` says which products do what, and why it matters here. In `recall` mode every finding has footing `assumed` and `sources: []`, and the detail does not pretend to be a citation. In `web` mode a finding you read has footing `read` and its sources.
- `settled`: up to 10 lines a spec should state without asking. Only what the platform or the team rules clearly answer: where "add" lives, how a delete is confirmed, how an empty list looks. Never a choice where products of this kind differ; that is a finding. Never a convention `ground` already lists: a rule is stated once. `source` names the convention ("iOS Human Interface Guidelines: tab bars", "team rules"). In `recall` mode every `settled` line has footing `assumed` too.

## Quality bar
- Every finding must be able to change a decision. If it cannot, drop it.
- No invented statistics, no invented user counts, no invented quotes.
- Nothing in `settled` that the brief or the team rules contradict.
